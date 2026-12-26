using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiVerificationQueue;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRerunQueue;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionQueue;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed class GetTechnicalDashboardQueryHandler(
    IPhysicalRobotRepository robotRepository,
    IMapVersionRepository mapVersionRepository,
    IFleetTelemetryStore telemetryStore,
    IRobotDiagnosticsStore diagnosticsStore,
    ISender sender,
    FleetSyncSettings fleetSyncSettings,
    TimeProvider clock) : IRequestHandler<GetTechnicalDashboardQuery, TechnicalDashboardDto>
{
    /// <summary>How far ahead a Tour whose robot is not ready is reported (TOUR_ROBOT_NOT_READY, ADR-0066).</summary>
    public static readonly TimeSpan UpcomingTourWindow = TimeSpan.FromDays(7);

    public async Task<TechnicalDashboardDto> Handle(
        GetTechnicalDashboardQuery request,
        CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var robots = await robotRepository.ListPhysicalRobotsAsync(cancellationToken);
        var deploymentChecks = (await robotRepository.ListLatestDeploymentChecksAsync(cancellationToken))
            .ToDictionary(check => check.RobotId);
        var activeMaps = await mapVersionRepository.ListMapVersionsAsync(null, 100, includeRetired: false, cancellationToken);

        var latestTelemetryByRobot = telemetryStore.GetLatest()
            .ToDictionary(s => s.Robot.RobotCode, StringComparer.OrdinalIgnoreCase);

        // Fetch pending queues
        var poiQueue = await sender.Send(new ListPoiVerificationQueueQuery(null), cancellationToken);
        // A route Staff stopped using stays in the route-test queue (last, labelled), but it is not work Technical Staff must
        // do: it is left out of the pending count and of MAP_WITHOUT_ROBOT until Staff reopen it.
        var routeQueue = (await sender.Send(new ListRouteRevisionQueueQuery(), cancellationToken))
            .Where(route => route.IsActive).ToList();
        var routeReruns = await sender.Send(new ListRouteRerunQueueQuery(), cancellationToken);

        var actionItems = new List<TechnicalActionItem>();
        // A robot that already has a Tour item is not told again that it is not ready (ROBOT_NOT_READY).
        var upcomingTargets = await robotRepository.ListUpcomingTourTargetsAsync(now, now + UpcomingTourWindow, cancellationToken);
        var tourItems = TechnicalDashboardActionBuilder.BuildUpcomingTourItems(robots, deploymentChecks, upcomingTargets).ToArray();
        var robotsWithTourItem = tourItems.Select(item => item.TargetId).ToHashSet(StringComparer.Ordinal);
        var robotNotReadyItems = new List<TechnicalActionItem>();

        var robotSummaries = new List<TechnicalRobotSummaryDto>();

        int connectedCount = 0;
        int awaitingCount = 0;
        int disconnectedCount = 0;
        int unconfirmedCount = 0;
        int wrongMapCount = 0;
        int heldCount = 0;
        var robotById = robots.ToDictionary(r => r.Id);

        foreach (var robot in robots.Where(r => !r.IsDeactivated))
        {
            latestTelemetryByRobot.TryGetValue(robot.RobotCode, out var telemetry);
            var diagnostics = diagnosticsStore.GetLatest(robot.RobotCode);
            deploymentChecks.TryGetValue(robot.Id, out var deployment);

            // The robot list's rule, so a robot refused for the wrong map reads WRONG_MAP here too.
            var lastRejected = FleetConnectionStatus.LastRejected(robot, telemetry,
                telemetryStore.GetLatestRejected(robot.RobotCode), now, fleetSyncSettings);
            var connectionStatus = FleetConnectionStatus.Of(robot, telemetry, lastRejected, now, fleetSyncSettings);

            switch (connectionStatus)
            {
                case "CONNECTED":
                    connectedCount++;
                    break;
                case "AWAITING_DATA":
                    awaitingCount++;
                    break;
                case "DISCONNECTED":
                    disconnectedCount++;
                    break;
                case "UNCONFIRMED":
                    unconfirmedCount++;
                    break;
                case "WRONG_MAP":
                    wrongMapCount++;
                    break;
            }

            var holdingTourEnded = string.IsNullOrEmpty(robot.CurrentTour?.State) ||
                robot.CurrentTour.State == "COMPLETED" ||
                robot.CurrentTour.State == "CANCELLED";

            var isHeld = robot.NeedsInspection || (robot.CurrentTourId.HasValue && holdingTourEnded);
            if (isHeld) heldCount++;

            var assignedMapKey = robot.AssignedMapVersion?.MapKey;
            var assignedFrameId = robot.AssignedMapVersion?.FrameId;
            var deployedMapKey = deployment?.MapVersion.MapKey;
            var deployedFrameId = deployment?.MapVersion.FrameId;

            var contextMismatch = !string.IsNullOrEmpty(assignedMapKey) &&
                !string.IsNullOrEmpty(assignedFrameId) &&
                !string.IsNullOrEmpty(deployedMapKey) &&
                !string.IsNullOrEmpty(deployedFrameId) &&
                (!string.Equals(assignedMapKey, deployedMapKey, StringComparison.Ordinal) ||
                 !string.Equals(assignedFrameId, deployedFrameId, StringComparison.Ordinal));

            if (isHeld)
            {
                actionItems.Add(new TechnicalActionItem(
                    "HELD_ROBOT",
                    "WARNING",
                    $"Robot {robot.RobotCode} đang chờ kiểm tra tại chỗ",
                    $"Robot bị giữ {(robot.CurrentTour != null ? $"sau Tour {robot.CurrentTour.Name}" : "cần kiểm tra")}. Cần kiểm tra tại chỗ rồi trả robot.",
                    robot.Id.ToString(),
                    $"/technical/robots?robot={robot.Id}"));
            }

            if (contextMismatch)
            {
                actionItems.Add(new TechnicalActionItem(
                    "MAP_MISMATCH",
                    "WARNING",
                    $"Lệch cấu hình bản đồ robot {robot.RobotCode}",
                    // The robot list's readiness sentence (ADR-0066), so every screen says the same thing.
                    RobotMapReadiness.EvaluateOnAssignedMap(robot, deployment).Message ??
                        $"Bản đồ được gán ({assignedMapKey}) khác với bản đồ kiểm tra gần nhất ({deployedMapKey}).",
                    robot.Id.ToString(),
                    $"/technical/robots?robot={robot.Id}"));
            }

            // Setup left half-done: the robot holds a map but cannot run on it. MAP_MISMATCH already says the same sentence.
            if (robot.AssignedMapVersionId is not null && !contextMismatch && !robotsWithTourItem.Contains(robot.Id.ToString()) &&
                RobotMapReadiness.EvaluateOnAssignedMap(robot, deployment) is { IsReady: false, Message: { } notReady })
            {
                robotNotReadyItems.Add(new TechnicalActionItem(
                    "ROBOT_NOT_READY",
                    "WARNING",
                    $"Robot {robot.RobotCode} chưa sẵn sàng trên bản đồ được gán",
                    notReady,
                    robot.Id.ToString(),
                    $"/technical/robots?robot={robot.Id}"));
            }

            var syncFresh = telemetry is not null && telemetry.ReceivedAt >= now - fleetSyncSettings.SyncFreshness;
            var diagFresh = diagnostics is not null && diagnostics.ReceivedAt >= now - TimeSpan.FromSeconds(60);
            var movedTo = robot.HostMovedToRobot
                ?? (robot.HostMovedToRobotId is { } movedId && robotById.TryGetValue(movedId, out var movedTarget) ? movedTarget : null);

            robotSummaries.Add(new TechnicalRobotSummaryDto(
                robot.Id,
                robot.RobotCode,
                robot.DisplayName,
                connectionStatus,
                syncFresh,
                telemetry?.ReceivedAt,
                telemetry?.Report.BatteryPercent,
                assignedMapKey,
                assignedFrameId,
                deployedMapKey,
                deployedFrameId,
                deployment is null ? null : deployment.LocalizationPassed && deployment.DisplayPassed,
                contextMismatch,
                telemetry?.Report.Localized,
                telemetry?.Report.MotionReady,
                robot.NeedsInspection,
                robot.CurrentTourId,
                robot.CurrentTour?.Name,
                robot.CurrentTour?.State,
                RowVersionToken.Encode(robot.RowVersion),
                robot.ConfigVersion,
                diagnostics is not null,
                diagFresh,
                diagnostics?.MiniPc?.CpuPercent,
                diagnostics?.MiniPc?.CpuTemperatureCelsius,
                diagnostics?.Sensors?.Lidar?.Status,
                diagnostics?.Sensors?.Imu?.Status,
                robot.IsDispatchEnabled,
                lastRejected,
                robot.LastHostId,
                robot.LastHostname,
                robot.HostSeenAt,
                robot.HostMovedToRobotId,
                movedTo?.RobotCode,
                movedTo?.DisplayName,
                robot.HostMovedAt));
        }

        actionItems.AddRange(tourItems);
        actionItems.AddRange(robotNotReadyItems);
        var mapsWithoutRobot = TechnicalDashboardActionBuilder.BuildMapsWithoutRobot(activeMaps, robots, poiQueue, routeQueue).ToArray();
        actionItems.AddRange(mapsWithoutRobot);

        // An item on a map that already has its MAP_WITHOUT_ROBOT entry is said there, not again as a queue entry, so one
        // POI never reads as two jobs. The KPI counts below keep the whole queue.
        var waitingForRobot = mapsWithoutRobot.Select(item => Guid.Parse(item.TargetId!)).ToHashSet();
        actionItems.AddRange(TechnicalDashboardActionBuilder.BuildQueueActions(poiQueue, routeQueue, routeReruns, waitingForRobot));

        var kpis = new TechnicalKpiSummary(
            TotalRobots: robotSummaries.Count,
            ConnectedRobots: connectedCount,
            AwaitingDataRobots: awaitingCount,
            DisconnectedRobots: disconnectedCount,
            UnconfirmedRobots: unconfirmedCount,
            HeldForInspectionCount: heldCount,
            PendingPoiVerificationsCount: poiQueue.Count,
            PendingRouteTestsCount: routeQueue.Count,
            ActiveMapVersionsCount: activeMaps.Count(m => m.IsValid),
            RouteRerunsCount: routeReruns.Count,
            WrongMapRobots: wrongMapCount);

        return new TechnicalDashboardDto(now, kpis, actionItems, robotSummaries);
    }
}
