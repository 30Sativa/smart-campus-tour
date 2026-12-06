using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// "Gửi kiểm lại cùng vị trí": after a FAIL caused by the robot, Staff send the same pose for a new check. One result per
/// revision stays the rule, so the current revision is copied unchanged into a new revision (same navigation fingerprint)
/// and that new revision is submitted, in the one transaction of <see cref="IPoiMutationCommand{TResponse}"/>.
/// </summary>
public sealed record ResubmitPoiSamePoseCommand(Guid ActorUserId, Guid ProposalId, SubmitPoiProposalRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;

public sealed class ResubmitPoiSamePoseCommandValidator : AbstractValidator<ResubmitPoiSamePoseCommand>
{
    public ResubmitPoiSamePoseCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}

public sealed class ResubmitPoiSamePoseCommandHandler(
    IMapVersionRepository mapRepository,
    IPoiProposalRepository proposalRepository,
    IPoiVerificationRepository verificationRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    MapPoiSettings settings,
    TimeProvider timeProvider)
    : IRequestHandler<ResubmitPoiSamePoseCommand, PoiProposalView>
{
    public async Task<PoiProposalView> Handle(ResubmitPoiSamePoseCommand command, CancellationToken cancellationToken)
    {
        // The operation name keeps a plain submit's request hash from matching this one under a reused requestId.
        var requestHash = RequestPayloadHash.Compute(new
        {
            Operation = "resubmit-same-pose", command.ProposalId, command.Request.ExpectedRevisionNumber
        });
        await requestLock.LockRequestAsync(command.ActorUserId, command.Request.RequestId, $"poi-resubmit:{command.ProposalId:D}", cancellationToken);
        // The new revision's submission carries the request id, so a committed retry finds it and changes nothing.
        var priorSubmission = await proposalRepository.FindSubmissionRequestAsync(command.ActorUserId, command.Request.RequestId, cancellationToken);
        if (priorSubmission is not null)
        {
            MapPoiRequestIdempotency.EnsureSameRequest(priorSubmission.RequestHash, requestHash);
            var priorProposal = await proposalRepository.FindProposalAsync(command.ProposalId, cancellationToken)
                ?? throw new NotFoundException("POI proposal", command.ProposalId);
            return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, priorProposal,
                await proposalRepository.FindCurrentRevisionAsync(command.ProposalId, cancellationToken)
                    ?? throw new ConflictException("The proposal has no current revision."), cancellationToken);
        }

        var proposal = await proposalRepository.LockProposalAsync(command.ProposalId, cancellationToken)
            ?? throw new NotFoundException("POI proposal", command.ProposalId);
        PoiProposalRules.EnsureCurrent(proposal, command.Request.ExpectedRevisionNumber, command.Request.ExpectedRowVersion);
        var previous = await proposalRepository.FindCurrentRevisionAsync(proposal.Id, cancellationToken)
            ?? throw new ConflictException("The proposal's current revision is missing.");
        var effective = await verificationRepository.FindLatestVerificationByFingerprintAsync(
            proposal.Id, previous.NavigationFingerprint, cancellationToken);
        if (effective?.ResultCode == "PASS")
            throw new ConflictException("POI đã đạt kiểm chứng ở đúng vị trí, hướng và góc camera này nên không cần gửi kiểm lại.",
                PoiProposalRules.AlreadyPassedCode);
        if (await proposalRepository.FindSubmissionAsync(previous.Id, cancellationToken) is null)
            throw new ConflictException("Bản hiện tại của POI chưa được gửi kiểm. Hãy gửi kiểm như bình thường.",
                PoiProposalRules.NotSubmittedCode);
        // The current revision is the newest, so its own result, when there is one, is the effective one.
        if (effective is null || effective.ProposalRevisionId != previous.Id)
            throw new ConflictException("POI đang chờ Kỹ thuật kiểm tra nên chưa gửi kiểm lại được.",
                PoiProposalRules.AwaitingResultCode);

        var map = await mapRepository.FindMapVersionAsync(previous.MapVersionId, includePackage: true, cancellationToken)
            ?? throw new NotFoundException("Map version", previous.MapVersionId);
        await mapRepository.LockMapPreparationStateAsync(map.Id, cancellationToken);
        await MapRetirement.EnsureActiveAsync(mapRepository, map.Id, cancellationToken);
        (await MapPreparationEligibility.LoadAsync(mapRepository, map, cancellationToken)).EnsureCanUse();
        var draft = new PoiProposalDraft(previous.MapVersionId, previous.Name, previous.Purpose, previous.Description,
            previous.X, previous.Y, previous.Yaw, previous.CameraPreset);
        // The same check a content-only revision gets: the pose is unchanged, so only the free-cell rule applies.
        PoiProposalRules.ValidateWrittenPosition(map, draft, settings, previous);

        var now = timeProvider.GetUtcNow();
        var nextNumber = proposal.CurrentRevision + 1;
        var revision = PoiProposalRules.CreateRevision(proposal.Id, nextNumber, command.ActorUserId,
            command.Request.RequestId, requestHash, draft, now);
        // An exact copy: the new check must apply to the very fingerprint that failed.
        revision.NavigationFingerprint = previous.NavigationFingerprint;
        revision.MapVersion = map;
        proposal.CurrentRevision = nextNumber;
        proposal.UpdatedAt = now;
        proposalRepository.Add(revision);
        // The revision row exists before its submission refers to it.
        await dbContext.SaveChangesAsync(cancellationToken);
        proposalRepository.Add(new PoiProposalSubmission
        {
            Id = Guid.NewGuid(),
            ProposalRevisionId = revision.Id,
            SubmittedByUserId = command.ActorUserId,
            RequestId = command.Request.RequestId,
            RequestHash = requestHash,
            SubmittedAt = now
        });
        proposalRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = PoiProposalRules.ResubmittedSamePoseAudit,
            EntityType = "PoiProposal",
            EntityId = proposal.Id.ToString("D"),
            ResultCode = "SUBMITTED",
            DataJson = JsonSerializer.Serialize(new
            {
                revision = nextNumber, copiedFromRevision = previous.RevisionNumber, failedVerificationId = effective.Id,
                mapVersionId = map.Id
            }),
            OccurredAt = now
        });
        // The caller needs the new SQL rowversion for its next optimistic update.
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, proposal, revision, cancellationToken);
    }
}
