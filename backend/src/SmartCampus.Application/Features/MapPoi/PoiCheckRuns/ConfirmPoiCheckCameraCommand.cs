using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ConfirmPoiCheckCameraRequest(bool Confirmed, string? Note = null);

public sealed record ConfirmPoiCheckCameraCommand(Guid RunId, Guid ActorUserId, bool Confirmed, string? Note)
    : ITourMutationCommand<PoiCheckRunView>;

public sealed class ConfirmPoiCheckCameraCommandValidator : AbstractValidator<ConfirmPoiCheckCameraCommand>
{
    public ConfirmPoiCheckCameraCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.Note).MaximumLength(1000);
    }
}

public sealed class ConfirmPoiCheckCameraCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    IPoiVerificationRepository verificationRepository,
    IPoiQueueNotifier? queueNotifier = null,
    ITechnicalNavAndPoiCheckNotifier? notifier = null,
    TimeProvider? clock = null)
    : IRequestHandler<ConfirmPoiCheckCameraCommand, PoiCheckRunView>
{
    public async Task<PoiCheckRunView> Handle(ConfirmPoiCheckCameraCommand command, CancellationToken ct)
    {
        var run = await poiCheckRuns.LockByIdAsync(command.RunId, ct)
            ?? throw new NotFoundException("POI check run", command.RunId);

        if (run.Status != PoiCheckRunStatuses.Arrived || run.Result is not null)
            throw new ConflictException("Lượt kiểm tra chưa ở trạng thái Arrived hoặc đã kết thúc.", "RUN_NOT_ARRIVED");

        var now = (clock ?? TimeProvider.System).GetUtcNow();
        var note = string.IsNullOrWhiteSpace(command.Note) ? null : command.Note.Trim();
        run.CameraConfirmedAt = now;
        run.CameraConfirmedByUserId = command.ActorUserId;
        run.CameraNote = note;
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
                    : $"Kiểm tra bằng robot {run.PhysicalRobot.RobotCode} đạt ngưỡng vị trí và camera.";
                var requestHash = RequestPayloadHash.Compute(new
                {
                    run.Id,
                    run.PoiRevisionId,
                    run.PhysicalRobotId,
                    Confirmed = true,
                    Note = note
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
                    evidencePhotoUrlsJson: null,
                    reached: null,
                    stopped: null,
                    localizationPassed: null,
                    cameraPresetConfirmed: null,
                    now);
                queueNotifier?.PoiQueueChanged();
            }
        }
        else
        {
            run.Result = PoiCheckRunResults.Fail;
            run.FailureCode = "CAMERA_REJECTED";
            run.FailureMessage = note ?? "Kỹ thuật viên từ chối kết quả camera.";
        }

        notifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
        return PoiCheckRunMapper.ToView(run);
    }
}
