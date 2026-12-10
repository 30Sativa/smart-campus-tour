using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// ADR-0095, update 2026-12-10: the on-site answer of the Technical Staff member who started the run. <c>PhotoUrl</c> is
/// one photo that member uploaded through the ADR-0078 signed evidence-photo upload; it is required for a PASS.
/// </summary>
public sealed record ConfirmPoiCheckCameraRequest(bool Confirmed, string? Note = null, string? PhotoUrl = null);

public sealed record ConfirmPoiCheckCameraCommand(Guid RunId, Guid ActorUserId, bool Confirmed, string? Note, string? PhotoUrl = null)
    : ITourMutationCommand<PoiCheckRunView>;

public sealed class ConfirmPoiCheckCameraCommandValidator : AbstractValidator<ConfirmPoiCheckCameraCommand>
{
    public ConfirmPoiCheckCameraCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.Note).MaximumLength(1000);
        RuleFor(c => c.PhotoUrl).MaximumLength(500);
    }
}

public sealed class ConfirmPoiCheckCameraCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    IPoiVerificationRepository verificationRepository,
    CloudinarySettings cloudinarySettings,
    IPoiQueueNotifier? queueNotifier = null,
    ITechnicalNavAndPoiCheckNotifier? notifier = null,
    TimeProvider? clock = null)
    : IRequestHandler<ConfirmPoiCheckCameraCommand, PoiCheckRunView>
{
    public const string PhotoRequiredMessage = "Cần chụp một ảnh tại chỗ trước khi xác nhận POI đạt.";

    public async Task<PoiCheckRunView> Handle(ConfirmPoiCheckCameraCommand command, CancellationToken ct)
    {
        var run = await poiCheckRuns.LockByIdAsync(command.RunId, ct)
            ?? throw new NotFoundException("POI check run", command.RunId);

        // The one who pressed "Chạy tới điểm" stands by the robot holding the e-stop; only they answer for the run.
        if (run.StartedByUserId != command.ActorUserId)
            throw new ForbiddenException("Chỉ người đã bấm chạy lượt kiểm tra này mới xác nhận tại chỗ được.", PoiCheckRunCodes.StarterOnly);

        if (run.Status != PoiCheckRunStatuses.Arrived || run.Result is not null)
            throw new ConflictException("Lượt kiểm tra chưa ở trạng thái Arrived hoặc đã kết thúc.", "RUN_NOT_ARRIVED");

        var photoUrl = string.IsNullOrWhiteSpace(command.PhotoUrl) ? null : command.PhotoUrl.Trim();
        // ADR-0078: the same check as a deployment check's photos, for exactly one photo.
        var photos = TechnicalEvidencePhotos.Normalize(photoUrl is null ? null : new[] { photoUrl }, cloudinarySettings, command.ActorUserId);
        if (command.Confirmed && photos.Count == 0)
        {
            throw new ValidationException([new ValidationFailure(nameof(command.PhotoUrl), PhotoRequiredMessage)
                { ErrorCode = PoiCheckRunCodes.PhotoRequired }]);
        }

        var now = (clock ?? TimeProvider.System).GetUtcNow();
        var note = string.IsNullOrWhiteSpace(command.Note) ? null : command.Note.Trim();
        run.CameraConfirmedAt = now;
        run.CameraConfirmedByUserId = command.ActorUserId;
        run.CameraNote = note;
        run.PhotoRef = photos.Count == 0 ? null : photos[0];
        run.FinishedAt = now;

        if (command.Confirmed)
        {
            run.Result = PoiCheckRunResults.Pass;
            var revision = await poiCheckRuns.FindPoiRevisionWithDetailsAsync(run.PoiRevisionId, ct)
                ?? throw new NotFoundException("POI proposal revision", run.PoiRevisionId);

            if (revision.PoiVerificationRecord is null)
            {
                var evidenceNote = note is not null
                    ? $"Kiểm tra bằng robot {run.PhysicalRobot.RobotCode}: {note}"
                    : $"Kiểm tra bằng robot {run.PhysicalRobot.RobotCode} đạt ngưỡng vị trí, có ảnh tại chỗ.";
                var requestHash = RequestPayloadHash.Compute(new
                {
                    run.Id,
                    run.PoiRevisionId,
                    run.PhysicalRobotId,
                    Confirmed = true,
                    Note = note,
                    EvidencePhotoUrls = photos
                });
                PoiRevisionPassRecorder.RecordPass(
                    verificationRepository,
                    revision,
                    run.PhysicalRobot,
                    command.ActorUserId,
                    run.Id,
                    requestHash,
                    PoiVerificationMethods.RobotRun,
                    evidenceNote,
                    // "Đã kiểm" reads the record's photos, so the on-site photo shows there too.
                    TechnicalEvidencePhotos.Write(photos),
                    reached: null,
                    stopped: null,
                    localizationPassed: null,
                    cameraPresetConfirmed: null,
                    now,
                    photos.Count);
                queueNotifier?.PoiQueueChanged();
            }
        }
        else
        {
            run.Result = PoiCheckRunResults.Fail;
            run.FailureCode = PoiCheckRunCodes.OnSiteRejected;
            run.FailureMessage = note ?? "Người chạy kiểm tra xác nhận tại chỗ: không đạt.";
        }

        notifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
        return PoiCheckRunMapper.ToView(run);
    }
}
