using System.Globalization;
using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// ADR-0098: drives a route test run leg by leg from the robot's results, the same way a POI check run follows its one GoTo
/// (ADR-0095): poll delivers the ROUTE_TEST GoTo (or a Cancel by targetCommandId), the result measures arrivedPose against
/// the leg target with <see cref="PoiArrivalEvaluator"/> (0.7 m), and the sweeper or poll times it out after
/// <c>FleetCommands:LegResultTimeout</c>. Within the threshold the next leg is queued; the last leg writes the route's PASS
/// through <see cref="RouteTestRunRecorder"/>. Any deviation, failure, map mismatch or timeout ends the run; the legs already
/// arrived stay Arrived. Every caller holds the command's update lock and runs inside the Tour command transaction.
/// </summary>
public sealed class RouteRobotTestProgress(
    IRouteRobotTestRepository runs,
    IRouteRevisionRepository revisions,
    FleetCommandSettings settings,
    IRouteTestRunNotifier? notifier = null,
    IRouteQueueNotifier? queue = null)
{
    public const string DeviatedCode = "DEVIATED";
    public const string NavigationFailedCode = "NAVIGATION_FAILED";
    public const string RejectedCode = "REJECTED";
    public const string CancelledByRobotCode = "CANCELLED";

    /// <summary>
    /// The robot's open ROUTE_TEST command for this poll, or null. An open Cancel goes first; a pending GoTo is delivered only
    /// while Nav2 runs and <paramref name="stillReady"/> holds, like the POI check's.
    /// </summary>
    public async Task<RobotCommand?> PollAsync(Robot robot, FleetTelemetryReport report, Guid streamId, DateTimeOffset now,
        Func<FleetTelemetryReport, RobotCommand, bool> stillReady, CancellationToken ct)
    {
        if (await runs.FindOpenCancelForRobotAsync(robot.Id, ct) is not null &&
            await runs.LockOpenCancelForRobotAsync(robot.Id, ct) is { } standaloneCancel)
        {
            if (RobotCommandTimeouts.Decide(standaloneCancel, streamId, now, settings) is { } standaloneTimeout)
                standaloneCancel.MarkUnknown(now, standaloneTimeout.Reason);
            if (standaloneCancel.IsOpen)
            {
                if (standaloneCancel.State == RobotCommandStates.Pending) standaloneCancel.Deliver(streamId, now);
                return standaloneCancel;
            }
        }

        if (await runs.FindOpenGoToAsync(robot.Id, ct) is null) return null;
        var goTo = await runs.LockOpenGoToAsync(robot.Id, ct);
        if (goTo is null) return null;
        var cancel = await runs.LockOpenCancelAsync(goTo.Id, ct);
        if (RobotCommandTimeouts.Decide(goTo, streamId, now, settings) is { } timeout)
            cancel = await TimeOutAsync(goTo, timeout, now, ct) ?? cancel;
        if (cancel is not null && RobotCommandTimeouts.Decide(cancel, streamId, now, settings) is { } cancelTimeout)
            cancel.MarkUnknown(now, cancelTimeout.Reason);
        if (cancel is { IsOpen: true })
        {
            if (cancel.State == RobotCommandStates.Pending) cancel.Deliver(streamId, now);
            return cancel;
        }
        if (!goTo.IsOpen || goTo.State == RobotCommandStates.Unknown) return null;
        if (goTo.State == RobotCommandStates.Pending)
        {
            if (!(robot.NavActive && stillReady(report, goTo))) return null;
            goTo.Deliver(streamId, now);
            await DeliveredAsync(goTo, now, ct);
        }
        return goTo;
    }

    /// <summary>
    /// A ROUTE_TEST command past its time (poll and the sweeper): a Cancel turns UNKNOWN; an undelivered GoTo expires; a
    /// delivered one closes FAILED and a Cancel by targetCommandId is queued, and its run ends TimedOut. Returns the open Cancel.
    /// </summary>
    public async Task<RobotCommand?> TimeOutAsync(RobotCommand command, RobotCommandTimeout timeout, DateTimeOffset now, CancellationToken ct)
    {
        if (command.Kind == RobotCommandKinds.Cancel)
        {
            command.MarkUnknown(now, timeout.Reason);
            return null;
        }
        var cancel = await runs.LockOpenCancelAsync(command.Id, ct);
        if (timeout.State == RobotCommandStates.Expired)
            command.Expire(now, timeout.Reason);
        else
        {
            command.Finish(RobotCommandStates.Failed, now, timeout.Reason);
            if (cancel is null)
            {
                cancel = RouteTestRobotCommands.CancelOf(command, now, null);
                runs.Add(cancel);
            }
        }

        var run = await runs.LockRunByCommandIdAsync(command.Id, ct);
        if (run is not null && RouteRobotTestRunStatuses.IsOpen(run.Status) && LegOf(run, command.Id) is { } leg)
        {
            if (RouteRobotTestLegStatuses.IsOpen(leg.Status))
            {
                leg.Status = RouteRobotTestLegStatuses.Failed;
                leg.FinishedAt = now;
            }
            var names = await NamesAsync(run, ct);
            Finish(run, RouteRobotTestRunStatuses.TimedOut, timeout.Reason,
                $"Quá thời gian chờ robot ở chặng {LegLabel(leg, names)}.", now);
        }
        return cancel;
    }

    /// <summary>A ROUTE_TEST GoTo just reached a terminal or REJECTED state; moves its leg and run.</summary>
    public async Task OnGoToFinishedAsync(RobotCommand goTo, CommandArrivedPose? pose, DateTimeOffset now, CancellationToken ct)
    {
        if (await runs.LockOpenCancelAsync(goTo.Id, ct) is { } openCancel)
            openCancel.CloseCancel(now);
        var run = await runs.LockRunByCommandIdAsync(goTo.Id, ct);
        if (run is null || !RouteRobotTestRunStatuses.IsOpen(run.Status)) return;
        if (LegOf(run, goTo.Id) is not { } leg || !RouteRobotTestLegStatuses.IsOpen(leg.Status)) return;
        leg.FinishedAt = now;
        leg.StartedAt ??= now;
        var names = await NamesAsync(run, ct);
        switch (goTo.State)
        {
            case RobotCommandStates.Arrived:
                await ArrivedAsync(run, leg, goTo, pose, names, now, ct);
                break;
            case RobotCommandStates.Rejected:
                leg.Status = RouteRobotTestLegStatuses.Failed;
                Finish(run, RouteRobotTestRunStatuses.Failed, goTo.ReasonCode ?? RejectedCode,
                    $"Robot từ chối lệnh chạy thử ở chặng {LegLabel(leg, names)}.", now);
                break;
            case RobotCommandStates.Cancelled:
                leg.Status = RouteRobotTestLegStatuses.Failed;
                Finish(run, RouteRobotTestRunStatuses.Cancelled, goTo.ReasonCode ?? CancelledByRobotCode,
                    $"Lệnh chạy thử đã bị hủy trên robot ở chặng {LegLabel(leg, names)}.", now);
                break;
            default:
                leg.Status = RouteRobotTestLegStatuses.Failed;
                Finish(run, RouteRobotTestRunStatuses.Failed, goTo.ReasonCode ?? NavigationFailedCode,
                    $"Robot không tới được {RouteLegNodes.Name(leg.ToNode, names)} ở chặng {LegLabel(leg, names)}.", now);
                break;
        }
    }

    private async Task ArrivedAsync(RouteRobotTestRun run, RouteRobotTestLeg leg, RobotCommand goTo, CommandArrivedPose? pose,
        IReadOnlyList<RouteRevisionStopName> names, DateTimeOffset now, CancellationToken ct)
    {
        var measured = PoiArrivalEvaluator.Evaluate(run.MapVersionId, (double)leg.TargetX, (double)leg.TargetY, (double)leg.TargetYaw,
            pose?.X, pose?.Y, pose?.YawDeg, pose?.FrameId, pose?.MapVersionId, settings);
        leg.ArrivedX = pose?.X;
        leg.ArrivedY = pose?.Y;
        leg.DistanceErrorM = measured.DistanceErrorM;
        if (!measured.IsMapMatch)
        {
            leg.Status = RouteRobotTestLegStatuses.Failed;
            Finish(run, RouteRobotTestRunStatuses.Failed, measured.FailureCode ?? PoiArrivalEvaluator.MapMismatchCode,
                measured.FailureMessage ?? "Bản đồ khi robot tới điểm không khớp bản đồ của tuyến.", now);
            return;
        }
        // Cumulative evidence (ADR-0098): every route leg the robot drove, within the threshold or not. The approach from
        // wherever the robot stood is not a route leg.
        if (leg.LegIndex > 0 && measured.DistanceErrorM is { } distance)
            runs.Add(RobotLegEvidenceRecorder.Build(run.MapVersionId, leg.FromNode, leg.ToNode, null, run.Id, goTo.Id, now, distance,
                measured.IsWithinTolerance));
        if (!measured.IsWithinTolerance)
        {
            // A deviation on the approach fails the run too: the robot did not reach S.
            leg.Status = RouteRobotTestLegStatuses.Deviated;
            Finish(run, RouteRobotTestRunStatuses.Failed, DeviatedCode,
                $"Lệch {Metres(measured.DistanceErrorM ?? 0)} m (ngưỡng {Metres(settings.ArrivalToleranceMeters)} m) khi tới " +
                $"{RouteLegNodes.Name(leg.ToNode, names)} ở chặng {LegLabel(leg, names)}.", now);
            return;
        }

        leg.Status = RouteRobotTestLegStatuses.Arrived;
        var next = run.RouteRobotTestLegs.Where(item => item.LegIndex > leg.LegIndex).MinBy(item => item.LegIndex);
        if (next is null)
        {
            await PassAsync(run, now, ct);
            return;
        }
        // One open primary command per robot (UX_RobotCommands_OneOpenPrimary): the arrived GoTo is written closed before the
        // next one is inserted, inside the same transaction.
        await runs.FlushAsync(ct);
        var nextGoTo = RouteTestRobotCommands.GoTo(run.RobotId, goTo.MapKey!, goTo.FrameId!, next.TargetX, next.TargetY, next.TargetYaw,
            now, now + settings.AcceptWindow, run.StartedByUserId);
        runs.Add(nextGoTo);
        next.RobotCommandId = nextGoTo.Id;
        run.CurrentLegIndex = next.LegIndex;
        Audit(run, "ROUTE_TEST_RUN_LEG_ARRIVED", leg.Status, now, new { leg.LegIndex, leg.FromNode, leg.ToNode, leg.DistanceErrorM });
        notifier?.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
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
        queue?.RouteQueueChanged();
    }

    private async Task DeliveredAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct)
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
        notifier?.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
    }

    /// <summary>Ends an open run with its audit and hub event.</summary>
    internal void Finish(RouteRobotTestRun run, string status, string? code, string? message, DateTimeOffset now) =>
        RouteRobotTestRunEnd.Apply(runs, notifier, run, status, code, message, now, null);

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

/// <summary>How a route test run ends, shared by its progress and the Technical Staff cancel.</summary>
internal static class RouteRobotTestRunEnd
{
    public const string EntityType = "RouteRobotTestRun";

    public static void Apply(IRouteRobotTestRepository runs, IRouteTestRunNotifier? notifier, RouteRobotTestRun run, string status,
        string? code, string? message, DateTimeOffset now, Guid? actorUserId)
    {
        run.Status = status;
        run.FailureCode = code is { Length: > 100 } ? code[..100] : code;
        run.FailureMessage = message is { Length: > 1000 } ? message[..1000] : message;
        run.FinishedAt = now;
        runs.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId, RobotId = run.RobotId, Action = status switch
            {
                RouteRobotTestRunStatuses.Passed => "ROUTE_TEST_RUN_PASSED",
                RouteRobotTestRunStatuses.Cancelled => "ROUTE_TEST_RUN_CANCELLED",
                RouteRobotTestRunStatuses.TimedOut => "ROUTE_TEST_RUN_TIMED_OUT",
                _ => "ROUTE_TEST_RUN_FAILED"
            },
            EntityType = EntityType, EntityId = run.Id.ToString("D"), ResultCode = code ?? status, OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { run.RouteRevisionId, run.CurrentLegIndex, run.RouteTestRunId })
        });
        notifier?.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
    }
}
