using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiProposal;

public sealed class DiscardPoiProposalCommandHandler(
    IPoiProposalRepository proposalRepository,
    IPoiVerificationRepository verificationRepository,
    IApplicationDbContext dbContext,
    TimeProvider timeProvider)
    : IRequestHandler<DiscardPoiProposalCommand, PoiProposalView>
{
    public async Task<PoiProposalView> Handle(DiscardPoiProposalCommand command, CancellationToken cancellationToken)
    {
        // The same row lock as revise, submit, verify and import, so none of them can interleave with this check.
        var proposal = await proposalRepository.LockProposalAsync(command.ProposalId, cancellationToken)
            ?? throw new NotFoundException("POI proposal", command.ProposalId);
        var revision = await proposalRepository.FindCurrentRevisionAsync(proposal.Id, cancellationToken)
            ?? throw new ConflictException("The proposal's current revision is missing.");
        // A retried discard returns the same result instead of a stale-version conflict.
        if (proposal.DiscardedAt is not null)
            return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, proposal, revision, cancellationToken);

        PoiProposalRules.EnsureCurrent(proposal, command.Request.ExpectedRevisionNumber, command.Request.ExpectedRowVersion);
        var usedInRoute = (await proposalRepository.ListProposalsUsedInRoutesAsync([proposal.Id], cancellationToken))
            .Contains(proposal.Id);
        if (!PoiProposalRules.CanDiscard(proposal, usedInRoute))
            throw new ConflictException(
                "POI này đã nằm trong một tuyến (kể cả tuyến đã ngưng dùng) nên không thể xoá. Dùng \"Ngưng dùng\" để không chọn POI này cho tuyến mới.",
                PoiProposalRules.InRouteCode);

        var now = timeProvider.GetUtcNow();
        proposal.DiscardedAt = now;
        proposal.DiscardedByUserId = command.ActorUserId;
        proposal.UpdatedAt = now;
        proposalRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = "POI_PROPOSAL_DISCARDED",
            EntityType = "PoiProposal",
            EntityId = proposal.Id.ToString("D"),
            ResultCode = "DISCARDED",
            DataJson = JsonSerializer.Serialize(new { revision = proposal.CurrentRevision, sourcePoiId = proposal.SourcePoiId }),
            OccurredAt = now
        });
        // The caller needs the new SQL rowversion in the returned view.
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, proposal, revision, cancellationToken);
    }
}
