using System.Globalization;
using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Notifications;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetCommands.Flows;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>
/// ADR-0098: drives a route test run leg by leg from the robot's results, the same way a POI check run follows its one GoTo
/// (ADR-0095): poll delivers the ROUTE_TEST GoTo (or a Cancel by targetCommandId), the result measures arrivedPose against
/// the leg target with <see cref="PoiArrivalEvaluator"/> (0.7 m), and the sweeper or poll times it out after
/// <c>FleetCommands:LegResultTimeout</c>. 18/12/2026 update: a light failure fails only its leg — the arrival deviated past
/// the threshold (Deviated) or the robot reported FAILED with a Nav2 code (Failed, it stands still) — and the next leg is
/// queued with its own target, so the robot drives it from where it stands. A heavy failure stops the run at once as
/// <see cref="RouteRobotTestRunStatuses.Aborted"/> with an <see cref="RouteRobotTestAbortReasons"/> reason: the leg timed
/// out, the robot lost its connection (a new stream, LOCAL_LINK_LOSS, or no poll for <see cref="RobotCommandTimeouts.DisconnectedAfter"/>), it
/// was cancelled, or it reported an e-stop/safety code. A map mismatch or a REJECTED GoTo still ends the run Failed. After
/// the last leg the run is Passed (the route's PASS through <see cref="RouteTestRunRecorder"/>) only when every leg arrived;
/// otherwise it is Failed and the revision stays untested. Every caller holds the command's update lock and runs inside the
/// Tour command transaction. A run that ends Failed with failed points is Staff's news (the bell names the points), so
/// <c>staffNotices</c> is told then; the hub coalesces and the bell reads after the commit.
/// </summary>
public sealed class RouteRobotTestProgress(
    IRouteRobotTestRepository runs,
    IRobotCommandRepository robotCommands,
    IRouteRevisionRepository revisions,
    FleetCommandSettings settings,
    IRouteTestRunNotifier notifier,
    IRouteQueueNotifier queue,
    IStaffNoticeNotifier staffNotices) : IRobotRunProgress
{
    public const string DeviatedCode = "DEVIATED";
    public const string NavigationFailedCode = "NAVIGATION_FAILED";
    public const string RejectedCode = "REJECTED";
    public const string CancelledByRobotCode = "CANCELLED";
    /// <summary>The run ended with at least one failed leg (Deviated or Failed).</summary>
    public const string LegsFailedCode = "LEGS_FAILED";

    public string Purpose => RobotCommandPurposes.RouteTest;

    public async Task OnDeliveredAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct)
    {
        var run = await runs.LockRunByCommandIdAsync(goTo.Id, ct);
        if (run is null || !RouteRobotTestRunStatuses.IsOpen(run.Status)) return;
        if (LegOf(run, goTo.Id) is { Status: RouteRobotTestLegStatuses.Pending } leg)
        {
            leg.Status = RouteRobotTestLegStatuses.Running;
            leg.StartedAt = now;
        }
        if (run.Status == RouteRobotTestRunStatuses.Queued)
        {
            run.Status = RouteRobotTestRunStatuses.Running;
            Audit(run, "ROUTE_TEST_RUN_RUNNING", "DELIVERED", now, new { run.CurrentLegIndex });
        }
        notifier.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
    }

    /// <summary>The run is Aborted: DISCONNECTED for a new stream or a silent robot, otherwise TIMEOUT.</summary>
    public async Task OnTimedOutAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct)
    {
        var run = await runs.LockRunByCommandIdAsync(goTo.Id, ct);
        if (run is null || !RouteRobotTestRunStatuses.IsOpen(run.Status) || LegOf(run, goTo.Id) is not { } leg) return;
        var reason = RouteRobotTestAbortReasons.FromTimeout(goTo.ReasonCode!);
        var names = await NamesAsync(run, ct);
        Abort(run, leg, reason, goTo.ReasonCode!, reason == RouteRobotTestAbortReasons.Disconnected
            ? $"Mất kết nối với robot ở chặng {LegLabel(leg, names)}."
            : $"Quá thời gian chờ robot ở chặng {LegLabel(leg, names)}.", now);
    }

    /// <summary>A ROUTE_TEST GoTo just reached a terminal or REJECTED state; moves its leg and run.</summary>
    public async Task OnFinishedAsync(RobotCommand goTo, CommandArrivedPose? pose, DateTimeOffset now, CancellationToken ct)
    {
        var run = await runs.LockRunByCommandIdAsync(goTo.Id, ct);
        if (run is null || !RouteRobotTestRunStatuses.IsOpen(run.Status)) return;
        if (LegOf(run, goTo.Id) is not { } leg || !RouteRobotTestLegStatuses.IsOpen(leg.Status)) return;
        leg.FinishedAt = now;
        leg.StartedAt ??= now;
        var names = await NamesAsync(run, ct);
        switch (goTo.State)
        {
            case RobotCommandStates.Arrived:
                await ArrivedAsync(run, leg, goTo, pose, now, ct);
                break;
            case RobotCommandStates.Rejected when RouteRobotTestAbortReasons.FromRobotReason(goTo.ReasonCode) is { } rejectedHeavy:
                Abort(run, leg, rejectedHeavy, goTo.ReasonCode!, HeavyMessage(rejectedHeavy, leg, names), now);
                break;
            case RobotCommandStates.Rejected:
                // The robot refuses to drive (not ready): another leg would be refused the same way, so the run ends here.
                leg.Status = RouteRobotTestLegStatuses.Failed;
                leg.FailureCode = Code(goTo.ReasonCode ?? RejectedCode);
                Finish(run, RouteRobotTestRunStatuses.Failed, goTo.ReasonCode ?? RejectedCode,
                    $"Robot từ chối lệnh chạy thử ở chặng {LegLabel(leg, names)}.", now);
                break;
            case RobotCommandStates.Cancelled:
                Abort(run, leg, RouteRobotTestAbortReasons.Cancelled, goTo.ReasonCode ?? CancelledByRobotCode,
                    $"Lệnh chạy thử đã bị hủy trên robot ở chặng {LegLabel(leg, names)}.", now);
                break;
            default:
                if (RouteRobotTestAbortReasons.FromRobotReason(goTo.ReasonCode) is { } heavy)
                {
                    Abort(run, leg, heavy, goTo.ReasonCode!, HeavyMessage(heavy, leg, names), now);
                    break;
                }
                // Light: Nav2 could not reach the target and the robot stands still; the next leg starts from there.
                leg.Status = RouteRobotTestLegStatuses.Failed;
                leg.FailureCode = Code(goTo.ReasonCode ?? NavigationFailedCode);
                await AdvanceAsync(run, leg, goTo, now, ct);
                break;
        }
    }

    private static string HeavyMessage(string reason, RouteRobotTestLeg leg, IReadOnlyList<RouteRevisionStopName> names) => reason switch
    {
        RouteRobotTestAbortReasons.EStop => $"Robot dừng khẩn cấp (e-stop/an toàn) ở chặng {LegLabel(leg, names)}.",
        RouteRobotTestAbortReasons.Disconnected => $"Mất kết nối với robot ở chặng {LegLabel(leg, names)}.",
        _ => $"Lượt chạy thử dừng ở chặng {LegLabel(leg, names)}."
    };

    private async Task ArrivedAsync(RouteRobotTestRun run, RouteRobotTestLeg leg, RobotCommand goTo, CommandArrivedPose? pose,
        DateTimeOffset now, CancellationToken ct)
    {
        var measured = PoiArrivalEvaluator.Evaluate(run.MapVersionId, (double)leg.TargetX, (double)leg.TargetY, (double)leg.TargetYaw,
            pose?.X, pose?.Y, pose?.YawDeg, pose?.FrameId, pose?.MapVersionId, settings);
        leg.ArrivedX = pose?.X;
        leg.ArrivedY = pose?.Y;
        leg.DistanceErrorM = measured.DistanceErrorM;
        if (!measured.IsMapMatch)
        {
            // The robot is on another map: the next legs would be measured against the wrong map, so the run ends here.
            leg.Status = RouteRobotTestLegStatuses.Failed;
            leg.FailureCode = Code(measured.FailureCode ?? PoiArrivalEvaluator.MapMismatchCode);
            Finish(run, RouteRobotTestRunStatuses.Failed, measured.FailureCode ?? PoiArrivalEvaluator.MapMismatchCode,
                measured.FailureMessage ?? "Bản đồ khi robot tới điểm không khớp bản đồ của tuyến.", now);
            return;
        }
        // Cumulative evidence (ADR-0098): every route leg the robot drove, within the threshold or not. The approach from
        // wherever the robot stood is not a route leg.
        if (leg.LegIndex > 0 && measured.DistanceErrorM is { } distance)
            runs.Add(RobotLegEvidenceRecorder.Build(run.MapVersionId, leg.FromNode, leg.ToNode, null, run.Id, goTo.Id, now, distance,
                measured.IsWithinTolerance));
        // Light: a deviation fails this leg only (the approach too: the run can no longer pass) and the robot goes on.
        if (measured.IsWithinTolerance)
            leg.Status = RouteRobotTestLegStatuses.Arrived;
        else
        {
            leg.Status = RouteRobotTestLegStatuses.Deviated;
            leg.FailureCode = DeviatedCode;
        }
        await AdvanceAsync(run, leg, goTo, now, ct);
    }

    /// <summary>
    /// A leg ended Arrived, Deviated or Failed (light): queue the next leg with its own target, from wherever the robot stands.
    /// After the last leg the run is Passed when every leg arrived, otherwise Failed with the failed legs listed.
    /// </summary>
    private async Task AdvanceAsync(RouteRobotTestRun run, RouteRobotTestLeg leg, RobotCommand goTo, DateTimeOffset now, CancellationToken ct)
    {
        Audit(run, leg.Status == RouteRobotTestLegStatuses.Arrived ? "ROUTE_TEST_RUN_LEG_ARRIVED" : "ROUTE_TEST_RUN_LEG_FAILED",
            leg.FailureCode ?? leg.Status, now, new { leg.LegIndex, leg.FromNode, leg.ToNode, leg.DistanceErrorM, leg.FailureCode });
        var next = run.RouteRobotTestLegs.Where(item => item.LegIndex > leg.LegIndex).MinBy(item => item.LegIndex);
        if (next is null)
        {
            var failed = run.RouteRobotTestLegs.Count(item => item.Status != RouteRobotTestLegStatuses.Arrived);
            if (failed == 0)
                await PassAsync(run, now, ct);
            else
            {
                Finish(run, RouteRobotTestRunStatuses.Failed, LegsFailedCode, $"Tuyến chưa đạt · {failed} điểm lỗi.", now);
                staffNotices.StaffNoticesChanged();
            }
            return;
        }
        // One open primary command per robot (UX_RobotCommands_OneOpenPrimary): the arrived GoTo is written closed before the
        // next one is inserted, inside the same transaction.
        await runs.FlushAsync(ct);
        var nextGoTo = RobotCommand.RunGoTo(Purpose, run.RobotId, goTo.MapKey!, goTo.FrameId!, next.TargetX, next.TargetY, next.TargetYaw,
            now, now + settings.AcceptWindow, run.StartedByUserId);
        robotCommands.Add(nextGoTo);
        next.RobotCommandId = nextGoTo.Id;
        run.CurrentLegIndex = next.LegIndex;
        notifier.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
    }

    /// <summary>
    /// The last leg arrived: the route's PASS (VerificationMethod ROBOT_RUN) is written by the same recorder as the old manual
    /// record. The starter is both checker and participant, the measured time is the run's elapsed time, there is no video.
    /// The robot's readiness on the route is asked again; without it the run fails instead of writing a PASS.
    /// </summary>
    private async Task PassAsync(RouteRobotTestRun run, DateTimeOffset now, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(run.RouteRevisionId, ct);
        var map = await revisions.GetMapAsync(run.MapVersionId, ct);
        var robotCode = await revisions.GetRobotCodeAsync(run.RobotId, ct);
        var robot = robotCode is null ? null : await revisions.FindPhysicalRobotAsync(robotCode, ct);
        if (revision is null || map is null || robot is null)
        {
            Finish(run, RouteRobotTestRunStatuses.Failed, RobotMapReadiness.DeploymentCheckRequiredCode,
                "Không đọc được tuyến, bản đồ hoặc robot của lượt chạy thử.", now);
            return;
        }
        var deployment = await revisions.GetLatestDeploymentForRobotAsync(robot.Id, ct);
        var readiness = RobotMapReadiness.EvaluateForRoute(robot, deployment, map, revision);
        if (!readiness.IsReady || deployment is null)
        {
            Finish(run, RouteRobotTestRunStatuses.Failed, readiness.Code ?? RobotMapReadiness.DeploymentCheckRequiredCode,
                readiness.Message ?? "Robot không còn sẵn sàng trên bản đồ của tuyến.", now);
            return;
        }

        var stops = await revisions.GetStopsAsync(revision.Id, ct);
        var maxDeviation = run.RouteRobotTestLegs.Where(item => item.LegIndex > 0).Select(item => item.DistanceErrorM ?? 0).DefaultIfEmpty(0).Max();
        var elapsed = (int)Math.Ceiling((now - run.StartedAt).TotalSeconds);
        var recorded = await RouteTestRunRecorder.RecordAsync(revisions, new RouteTestRunRecorder.Input(
            revision.RouteId, revision, stops, map, deployment, robot, run.StartedByUserId, run.StartedByUserId, "PASS",
            AllStopsReached: true, SafelyStopped: true, LocalizationPassed: true, MeasuredDurationSeconds: elapsed, FailureReason: null,
            EvidenceNote: $"Robot {robot.RobotCode} đi trọn tuyến theo thứ tự mặc định; lệch lớn nhất {Metres(maxDeviation)} m.",
            RequestId: run.Id, RequestHash: SaveRouteRevisionHandler.Hash(new { RouteRobotTestRunId = run.Id }),
            // A voting route reads the driven order like the old runs (ADR-0065): the default one.
            TraversedStopIds: revision.ViewerChoosesNextStop ? stops.OrderBy(stop => stop.StopOrder).Select(stop => stop.Id).ToArray() : null,
            EvidencePhotoUrlsJson: null, VerificationMethod: RouteVerificationMethods.RobotRun,
            AuditData: new { revision.RevisionNumber, MapVersionId = map.Id, robot.RobotCode, RouteRobotTestRunId = run.Id,
                ElapsedSeconds = elapsed, MaxDeviationM = maxDeviation, VerificationMethod = RouteVerificationMethods.RobotRun }), now, ct);
        run.RouteTestRunId = recorded.Run.Id;
        Finish(run, RouteRobotTestRunStatuses.Passed, null, null, now);
        queue.RouteQueueChanged();
    }

    /// <summary>Ends an open run with its audit and hub event.</summary>
    internal void Finish(RouteRobotTestRun run, string status, string? code, string? message, DateTimeOffset now) =>
        RouteRobotTestRunEnd.Apply(runs, notifier, run, status, code, message, now, null);

    /// <summary>A heavy failure: the open leg fails with <paramref name="code"/>, the run is Aborted, later legs stay Pending.</summary>
    private void Abort(RouteRobotTestRun run, RouteRobotTestLeg leg, string reason, string code, string message, DateTimeOffset now)
    {
        if (RouteRobotTestLegStatuses.IsOpen(leg.Status))
        {
            leg.Status = RouteRobotTestLegStatuses.Failed;
            leg.FailureCode = Code(code);
            leg.FinishedAt = now;
        }
        RouteRobotTestRunEnd.Apply(runs, notifier, run, RouteRobotTestRunStatuses.Aborted, code, message, now, null, reason);
    }

    private static string Code(string code) => code is { Length: > 100 } ? code[..100] : code;

    private void Audit(RouteRobotTestRun run, string action, string resultCode, DateTimeOffset now, object data) =>
        runs.AddAuditLog(new AuditLog
        {
            RobotId = run.RobotId, Action = action, EntityType = RouteRobotTestRunEnd.EntityType, EntityId = run.Id.ToString("D"),
            ResultCode = resultCode, OccurredAt = now, DataJson = JsonSerializer.Serialize(data)
        });

    private async Task<IReadOnlyList<RouteRevisionStopName>> NamesAsync(RouteRobotTestRun run, CancellationToken ct) =>
        RouteRobotTestRunMapper.Names(await revisions.GetStopsAsync(run.RouteRevisionId, ct));

    private static RouteRobotTestLeg? LegOf(RouteRobotTestRun run, Guid commandId) =>
        run.RouteRobotTestLegs.FirstOrDefault(leg => leg.RobotCommandId == commandId);

    internal static string LegLabel(RouteRobotTestLeg leg, IReadOnlyList<RouteRevisionStopName> names) =>
        $"{leg.LegIndex} ({RouteLegNodes.Name(leg.FromNode, names)} → {RouteLegNodes.Name(leg.ToNode, names)})";

    // Vietnamese decimal comma without relying on ICU culture data, as PoiArrivalEvaluator does.
    internal static string Metres(double value) => value.ToString("0.00", CultureInfo.InvariantCulture).Replace('.', ',');
}
