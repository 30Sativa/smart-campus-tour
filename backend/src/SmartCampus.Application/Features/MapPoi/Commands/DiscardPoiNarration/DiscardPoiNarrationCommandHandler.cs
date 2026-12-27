using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiNarration;

public sealed class DiscardPoiNarrationCommandHandler(
    IPoiProposalRepository proposalRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    TimeProvider timeProvider)
    : IRequestHandler<DiscardPoiNarrationCommand, PoiNarrationRevisionView>
{
    public async Task<PoiNarrationRevisionView> Handle(DiscardPoiNarrationCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var requestHash = RequestPayloadHash.Compute(new
        {
            Operation = "DISCARD", command.ProposalId, command.RevisionNumber, request.ExpectedRowVersion
        });
        await requestLock.LockRequestAsync(command.ActorUserId, request.RequestId, PoiNarrationRules.LockOperation, cancellationToken);
        var replay = await PoiNarrationRules.ReplayAsync(proposalRepository, command.ActorUserId, request.RequestId, requestHash, cancellationToken);
        if (replay is not null) return replay;

        var proposal = await PoiNarrationRules.LockWritableProposalAsync(proposalRepository, command.ProposalId, cancellationToken);
        var draft = await proposalRepository.FindNarrationAsync(proposal.Id, command.RevisionNumber, cancellationToken)
            ?? throw new NotFoundException("POI narration", command.RevisionNumber);
        PoiNarrationRules.EnsureDraft(draft);
        PoiNarrationRules.EnsureRowVersion(draft, request.ExpectedRowVersion);
        if (await proposalRepository.FindNarrationInStateAsync(proposal.Id, PoiNarrationStates.Approved, cancellationToken) is null)
            throw new ConflictException("POI cần có thuyết minh. Sửa bản nháp này thay vì bỏ.", PoiNarrationRules.LastVersionCode);

        var now = timeProvider.GetUtcNow();
        draft.State = PoiNarrationStates.Discarded;
        proposalRepository.Add(PoiNarrationRules.Receipt(command.ActorUserId, request.RequestId, requestHash, "DISCARD", draft.Id, now));
        proposalRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = "POI_NARRATION_DISCARDED",
            EntityType = "PoiNarrationRevision",
            EntityId = draft.Id.ToString("D"),
            ResultCode = PoiNarrationStates.Discarded,
            DataJson = JsonSerializer.Serialize(new { proposalId = proposal.Id, draft.RevisionNumber }),
            OccurredAt = now
        });
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiNarrationRules.LoadViewAsync(proposalRepository, draft.Id, cancellationToken);
    }
}
