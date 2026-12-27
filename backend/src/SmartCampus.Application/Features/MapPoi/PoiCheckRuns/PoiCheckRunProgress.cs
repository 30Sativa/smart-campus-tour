using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetCommands.Flows;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

/// <summary>ADR-0095: a POI check run follows its one GoTo. A run that already ended (cancelled by the staff) stays as it is.</summary>
public sealed class PoiCheckRunProgress(IPoiCheckRunRepository runs, PoiCheckRunJournal journal, FleetCommandSettings settings) : IRobotRunProgress
{
    public string Purpose => RobotCommandPurposes.PoiCheck;

    public async Task OnDeliveredAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct)
    {
        if (await runs.LockByCommandIdAsync(goTo.Id, ct) is not { Status: PoiCheckRunStatuses.Queued } run) return;
        run.Begin();
        journal.Record(run, now);
    }

    public async Task OnTimedOutAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct)
    {
        if (await runs.LockByCommandIdAsync(goTo.Id, ct) is not { IsOpen: true } run) return;
        run.Fail(PoiCheckRunStatuses.TimedOut, goTo.ReasonCode!, "Quá thời gian thực hiện lệnh kiểm tra POI.", now);
        journal.Record(run, now);
    }

    public async Task OnFinishedAsync(RobotCommand goTo, CommandArrivedPose? pose, DateTimeOffset now, CancellationToken ct)
    {
        if (await runs.LockByCommandIdAsync(goTo.Id, ct) is not { IsOpen: true } run) return;
        switch (goTo.State)
        {
            case RobotCommandStates.Arrived:
                Arrived(run, goTo, pose, now);
                break;
            case RobotCommandStates.Rejected:
                run.Fail(PoiCheckRunStatuses.Failed, goTo.ReasonCode ?? "REJECTED", "Robot từ chối lệnh kiểm tra POI.", now);
                break;
            case RobotCommandStates.Cancelled:
                run.Fail(PoiCheckRunStatuses.Cancelled, goTo.ReasonCode ?? "CANCELLED", "Lệnh kiểm tra POI đã bị hủy.", now);
                break;
            default:
                run.Fail(PoiCheckRunStatuses.Failed, goTo.ReasonCode ?? "NAVIGATION_FAILED", "Robot điều hướng tới POI thất bại.", now);
                break;
        }
        journal.Record(run, now);
    }

    private void Arrived(PoiCheckRun run, RobotCommand goTo, CommandArrivedPose? pose, DateTimeOffset now)
    {
        var measured = PoiArrivalEvaluator.Evaluate(run.MapVersionId, (double)goTo.X!.Value, (double)goTo.Y!.Value, (double)goTo.Yaw!.Value,
            pose?.X, pose?.Y, pose?.YawDeg, pose?.FrameId, pose?.MapVersionId, settings);
        run.Measure(pose?.X, pose?.Y, pose?.YawDeg, measured.DistanceErrorM, measured.YawErrorDeg);
        if (measured.IsWithinTolerance) run.Arrive();
        else run.Fail(measured.IsMapMatch ? PoiCheckRunStatuses.Deviated : PoiCheckRunStatuses.Failed, measured.FailureCode!, measured.FailureMessage, now);
    }
}
