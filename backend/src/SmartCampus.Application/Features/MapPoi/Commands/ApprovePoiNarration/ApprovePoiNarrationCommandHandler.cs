using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;

public sealed class ApprovePoiNarrationCommandHandler(
    IPoiProposalRepository proposalRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    TimeProvider timeProvider)
    : IRequestHandler<ApprovePoiNarrationCommand, PoiNarrationRevisionView>
{
    public async Task<PoiNarrationRevisionView> Handle(ApprovePoiNarrationCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var requestHash = RequestPayloadHash.Compute(new
        {
            Operation = "APPROVE", command.ProposalId, command.RevisionNumber, request.ExpectedRowVersion
        });
        await requestLock.LockRequestAsync(command.ActorUserId, request.RequestId, PoiNarrationRules.LockOperation, cancellationToken);
        var replay = await PoiNarrationRules.ReplayAsync(proposalRepository, command.ActorUserId, request.RequestId, requestHash, cancellationToken);
        if (replay is not null) return replay;

        var proposal = await PoiNarrationRules.LockWritableProposalAsync(proposalRepository, command.ProposalId, cancellationToken);
        var draft = await proposalRepository.FindNarrationAsync(proposal.Id, command.RevisionNumber, cancellationToken)
            ?? throw new NotFoundException("POI narration", command.RevisionNumber);
        PoiNarrationRules.EnsureDraft(draft);
        PoiNarrationRules.EnsureRowVersion(draft, request.ExpectedRowVersion);
        if (draft.LastEditedByUserId == command.ActorUserId)
            throw new ConflictException("Bạn là người sửa bản nháp này lần cuối nên không thể tự duyệt. Một Staff khác cần duyệt.",
                PoiNarrationRules.SelfApprovalForbiddenCode);

        var now = timeProvider.GetUtcNow();
        var previous = await proposalRepository.FindNarrationInStateAsync(proposal.Id, PoiNarrationStates.Approved, cancellationToken);
        if (previous is not null)
        {
            previous.State = PoiNarrationStates.Superseded;
            // The filtered unique index allows one APPROVED row per POI at every statement, so the old row leaves first.
            await dbContext.SaveChangesAsync(cancellationToken);
        }
        draft.State = PoiNarrationStates.Approved;
        draft.ApprovedByUserId = command.ActorUserId;
        draft.ApprovedAt = now;
        proposalRepository.Add(PoiNarrationRules.Receipt(command.ActorUserId, request.RequestId, requestHash, "APPROVE", draft.Id, now));
        proposalRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = "POI_NARRATION_APPROVED",
            EntityType = "PoiNarrationRevision",
            EntityId = draft.Id.ToString("D"),
            ResultCode = PoiNarrationStates.Approved,
            DataJson = JsonSerializer.Serialize(new
            {
                proposalId = proposal.Id, draft.RevisionNumber, lastEditedByUserId = draft.LastEditedByUserId,
                supersededRevisionNumber = previous?.RevisionNumber
            }),
            OccurredAt = now
        });
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiNarrationRules.LoadViewAsync(proposalRepository, draft.Id, cancellationToken);
    }
}
