using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

internal static class PoiLifecycleChange
{
    public const string LockOperation = "poi-lifecycle";

    public static async Task<PoiProposalView> ApplyAsync(
        IPoiProposalRepository proposalRepository, IPoiVerificationRepository verificationRepository,
        IMapPoiRequestLock requestLock, IApplicationDbContext dbContext, TimeProvider timeProvider,
        Guid actorUserId, Guid proposalId, ChangePoiProposalLifecycleRequest request, bool retire,
        CancellationToken cancellationToken,
        Func<PoiProposal, PoiProposalRevision, CancellationToken, Task>? beforeChange = null)
    {
        await requestLock.LockRequestAsync(actorUserId, request.RequestId, LockOperation, cancellationToken);
        // The same row lock as revise, submit, verify, import, narration, discard and SaveRouteRevision.
        var proposal = await proposalRepository.LockProposalAsync(proposalId, cancellationToken)
            ?? throw new NotFoundException("POI proposal", proposalId);
        var revision = await proposalRepository.FindCurrentRevisionAsync(proposal.Id, cancellationToken)
            ?? throw new ConflictException("The proposal's current revision is missing.");
        PoiProposalRules.EnsureNotDiscarded(proposal);
        // Like discard: a retry of a change that already took effect returns the same result, not STALE_VERSION.
        if ((proposal.RetiredAt is not null) == retire)
            return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, proposal, revision, cancellationToken);
        if (!proposal.RowVersion.AsSpan().SequenceEqual(RowVersionToken.Decode(request.ExpectedRowVersion)))
            throw new ConflictException("POI vừa được người khác thay đổi. Tải lại rồi thử lại.", "STALE_VERSION");

        if (retire)
        {
            var hasPass = PoiProposalRules.HasPass(
                await verificationRepository.ListVerificationRecordsAsync([proposal.Id], cancellationToken));
            var usedInRoute = (await proposalRepository.ListProposalsUsedInRoutesAsync([proposal.Id], cancellationToken))
                .Contains(proposal.Id);
            if (!PoiProposalRules.CanRetire(proposal, hasPass, usedInRoute))
                throw new ConflictException(
                    hasPass
                        ? "POI này chưa nằm trong tuyến nào nên không cần ngưng dùng. Dùng \"Xoá điểm\" để xoá khỏi danh sách."
                        : "POI chưa từng đạt kiểm chứng nên không cần ngưng dùng. Dùng \"Xoá điểm\" để xoá khỏi danh sách.",
                    PoiProposalRules.NotRetirableCode);
        }

        if (beforeChange is not null) await beforeChange(proposal, revision, cancellationToken);
        var now = timeProvider.GetUtcNow();
        proposal.RetiredAt = retire ? now : null;
        proposal.RetiredByUserId = retire ? actorUserId : null;
        proposal.UpdatedAt = now;
        proposalRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId,
            Action = retire ? PoiProposalRules.RetiredAudit : PoiProposalRules.ReactivatedAudit,
            EntityType = "PoiProposal",
            EntityId = proposal.Id.ToString("D"),
            ResultCode = retire ? "RETIRED" : "REACTIVATED",
            DataJson = JsonSerializer.Serialize(new { revision = proposal.CurrentRevision, requestId = request.RequestId }),
            OccurredAt = now
        });
        // The caller needs the new SQL rowversion in the returned view.
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, proposal, revision, cancellationToken);
    }
}
