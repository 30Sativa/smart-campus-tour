using System.Text.Json;
using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RecordPoiVerificationCommand(Guid ActorUserId, Guid ProposalId, int RevisionNumber, VerifyPoiProposalRequest Request)
    : IPoiMutationCommand<PoiVerificationView>, SmartCampus.Application.Features.StaffNotifications.IStaffNoticeCommand, IPoiQueueCommand;

public sealed class RecordPoiVerificationCommandValidator : AbstractValidator<RecordPoiVerificationCommand>
{
    public RecordPoiVerificationCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.RevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRevisionNumber).Equal(command => command.RevisionNumber);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
        RuleFor(command => command.Request.RobotCode).NotEmpty().MaximumLength(100);
        RuleFor(command => command.Request.ResultCode).Must(value => value is "PASS" or "FAIL" or "Pass" or "Fail" or "pass" or "fail");
        RuleFor(command => command.Request.EvidenceNote).NotEmpty().MaximumLength(2000);
        RuleFor(command => command.Request.Reason).MaximumLength(1000);
    }
}

public sealed class RecordPoiVerificationCommandHandler(
    IMapVersionRepository mapRepository,
    IPoiProposalRepository proposalRepository,
    IPoiVerificationRepository verificationRepository,
    IMapPoiRequestLock requestLock,
    CloudinarySettings cloudinarySettings,
    TimeProvider timeProvider)
    : IRequestHandler<RecordPoiVerificationCommand, PoiVerificationView>
{
    public async Task<PoiVerificationView> Handle(RecordPoiVerificationCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var resultCode = request.ResultCode.Trim().ToUpperInvariant();
        var normalizedEvidence = request.EvidenceNote.Trim();
        var reason = string.IsNullOrWhiteSpace(request.Reason) ? null : request.Reason.Trim();
        var photos = TechnicalEvidencePhotos.Normalize(request.EvidencePhotoUrls, cloudinarySettings, command.ActorUserId);
        // ADR-0078: photos join the hash only when sent, so a request without them hashes as it did before.
        var requestHash = photos.Count == 0
            ? RequestPayloadHash.Compute(new
            {
                command.ProposalId, command.RevisionNumber, request.RobotCode,
                ResultCode = resultCode, request.Reached, request.Stopped, request.LocalizationPassed,
                request.CameraPresetConfirmed, Reason = reason, EvidenceNote = normalizedEvidence
            })
            : RequestPayloadHash.Compute(new
            {
                command.ProposalId, command.RevisionNumber, request.RobotCode,
                ResultCode = resultCode, request.Reached, request.Stopped, request.LocalizationPassed,
                request.CameraPresetConfirmed, Reason = reason, EvidenceNote = normalizedEvidence,
                EvidencePhotoUrls = photos
            });
        await requestLock.LockRequestAsync(command.ActorUserId, request.RequestId, $"poi-verification:{command.ProposalId:D}", cancellationToken);
        var prior = await verificationRepository.FindVerificationRequestAsync(command.ActorUserId, request.RequestId, cancellationToken);
        if (prior is not null)
        {
            MapPoiRequestIdempotency.EnsureSameRequest(prior.RequestHash, requestHash);
            return MapPoiReadModelMapper.ToVerificationView(prior);
        }

        var proposal = await proposalRepository.LockProposalAsync(command.ProposalId, cancellationToken)
            ?? throw new NotFoundException("POI proposal", command.ProposalId);
        PoiProposalRules.EnsureCurrent(proposal, command.RevisionNumber, request.ExpectedRowVersion);
        var revision = await proposalRepository.FindRevisionAsync(command.ProposalId, command.RevisionNumber, cancellationToken)
            ?? throw new NotFoundException("POI proposal revision", command.RevisionNumber);
        if (await proposalRepository.FindSubmissionAsync(revision.Id, cancellationToken) is null)
            throw new ConflictException("A POI proposal must be submitted before technical verification.");
        if (await verificationRepository.FindVerificationAsync(revision.Id, cancellationToken) is not null)
            throw new ConflictException("A technical result already exists for this immutable POI revision.");
        if (resultCode == "PASS" && !(request.Reached && request.Stopped && request.LocalizationPassed && request.CameraPresetConfirmed))
            throw new ValidationException("Đạt cần đủ cả bốn mục: tới đúng POI, dừng đúng vị trí, định vị đạt và đầu camera làm đúng.");
        if (resultCode == "FAIL" && (reason is null || (request.Reached && request.Stopped && request.LocalizationPassed && request.CameraPresetConfirmed)))
            throw new ValidationException("Không đạt cần lý do và ít nhất một mục chưa đạt.");

        var robot = await mapRepository.FindPhysicalRobotAsync(request.RobotCode.Trim(), cancellationToken)
            ?? throw new NotFoundException("Physical robot", request.RobotCode.Trim());
        await mapRepository.LockRobotDeploymentStateAsync(robot.Id, cancellationToken);
        RobotLifecycleRules.EnsureActive(robot);
        var latestDeployment = await mapRepository.GetLatestDeploymentCheckForRobotAsync(robot.Id, cancellationToken);
        var map = await mapRepository.FindMapVersionAsync(revision.MapVersionId, includePackage: true, cancellationToken)
            ?? throw new NotFoundException("Map version", revision.MapVersionId);
        // ADR-0066: read again behind the lock, since an assignment change holds it too.
        var current = await mapRepository.ReadRobotForReadinessAsync(robot.Id, cancellationToken) ?? robot;
        if (RobotMapReadiness.Evaluate(current, latestDeployment, map) is { IsReady: false } readiness)
            throw new ConflictException(readiness.Message!, "MAP_NOT_DEPLOYED");

        PoiProposalRules.ValidatePosition(map, new PoiProposalDraft(
            revision.MapVersionId, revision.Name, revision.Purpose, revision.Description,
            revision.X, revision.Y, revision.Yaw, revision.CameraPreset));
        var now = timeProvider.GetUtcNow();
        var result = new PoiVerificationRecord
        {
            Id = Guid.NewGuid(),
            ProposalRevisionId = revision.Id,
            MapVersionId = revision.MapVersionId,
            RobotId = robot.Id,
            NavigationFingerprint = revision.NavigationFingerprint,
            ResultCode = resultCode,
            Reached = request.Reached,
            Stopped = request.Stopped,
            LocalizationPassed = request.LocalizationPassed,
            CameraPresetConfirmed = request.CameraPresetConfirmed,
            Reason = reason,
            EvidenceNote = normalizedEvidence,
            EvidencePhotoUrlsJson = TechnicalEvidencePhotos.Write(photos),
            CheckedByUserId = command.ActorUserId,
            RequestId = request.RequestId,
            RequestHash = requestHash,
            CheckedAt = now,
            VerificationMethod = PoiVerificationMethods.ManualCheck,
        };
        verificationRepository.Add(result);
        verificationRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            RobotId = robot.Id,
            Action = resultCode == "PASS" ? "POI_TECHNICAL_VERIFIED" : "POI_TECHNICAL_REJECTED",
            EntityType = "PoiProposalRevision",
            EntityId = revision.Id.ToString("D"),
            ResultCode = resultCode,
            DataJson = JsonSerializer.Serialize(new { revision.ProposalId, revision.RevisionNumber, revision.MapVersionId,
                request.Reached, request.Stopped, request.LocalizationPassed, request.CameraPresetConfirmed,
                evidencePhotoCount = photos.Count }),
            OccurredAt = now
        });
        return MapPoiReadModelMapper.ToVerificationView(result, revision, map.MapKey, robot.RobotCode);
    }
}
