using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed record GetTechnicalDashboardQuery : IQuery<TechnicalDashboardDto>;

public sealed record TechnicalDashboardDto(
    DateTimeOffset CollectedAt,
    TechnicalKpiSummary Kpis,
    IReadOnlyList<TechnicalActionItem> ActionItems,
    IReadOnlyList<TechnicalRobotSummaryDto> Robots);

public sealed record TechnicalKpiSummary(
    int TotalRobots,
    int ConnectedRobots,
    int AwaitingDataRobots,
    int DisconnectedRobots,
    int UnconfirmedRobots,
    int HeldForInspectionCount,
    int PendingPoiVerificationsCount,
    int PendingRouteTestsCount,
    int ActiveMapVersionsCount,
    int RouteRerunsCount = 0);

public sealed record TechnicalActionItem(
    string Type, // "HELD_ROBOT", "MAP_MISMATCH", "POI_QUEUE", "ROUTE_QUEUE", "ROUTE_RERUN"
    string Severity, // "DANGER", "WARNING", "INFO"
    string Title,
    string Description,
    string? TargetId,
    string? LinkUrl);

public sealed record TechnicalRobotSummaryDto(
    Guid Id,
    string RobotCode,
    string? DisplayName,
    string ConnectionStatus,
    bool SyncFresh,
    DateTimeOffset? LastSeenAt,
    double? BatteryPercent,
    string? AssignedMapKey,
    string? AssignedFrameId,
    string? LatestDeployedMapKey,
    string? LatestDeployedFrameId,
    bool? LatestDeploymentPassed,
    bool ContextMismatch,
    bool? Localized,
    bool? MotionReady,
    bool NeedsInspection,
    Guid? CurrentTourId,
    string? CurrentTourName,
    string? CurrentTourState,
    string RowVersion,
    bool HasDiagnostics,
    bool DiagnosticsFresh,
    double? CpuPercent,
    double? CpuTemperatureCelsius,
    string? LidarStatus,
    string? ImuStatus,
    bool IsDispatchEnabled);

public sealed class GetTechnicalDashboardQueryHandler(
    IPhysicalRobotRepository robotRepository,
    IMapVersionRepository mapVersionRepository,
    IFleetTelemetryStore telemetryStore,
    IRobotDiagnosticsStore diagnosticsStore,
    ISender sender,
    FleetSyncSettings fleetSyncSettings,
    TimeProvider clock) : IRequestHandler<GetTechnicalDashboardQuery, TechnicalDashboardDto>
{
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

        var poiQueue = await sender.Send(new ListPoiVerificationQueueQuery(null), cancellationToken);
        var routeQueue = await sender.Send(new ListRouteRevisionQueueQuery(), cancellationToken);
        var routeReruns = await sender.Send(new ListRouteRerunQueueQuery(), cancellationToken);

        var actionItems = new List<TechnicalActionItem>();
        var robotSummaries = new List<TechnicalRobotSummaryDto>();
        var counters = new RobotCounters();

        foreach (var robot in robots.Where(r => !r.IsDeactivated))
        {
            latestTelemetryByRobot.TryGetValue(robot.RobotCode, out var telemetry);
            deploymentChecks.TryGetValue(robot.Id, out var deployment);
            var diagnostics = diagnosticsStore.GetLatest(robot.RobotCode);

            var summary = EvaluateRobot(robot, telemetry, deployment, diagnostics, now, counters, actionItems);
            robotSummaries.Add(summary);
        }

        AppendQueueActionItems(actionItems, poiQueue.Count, routeQueue.Count, routeReruns.Count);

        var kpis = new TechnicalKpiSummary(
            TotalRobots: robotSummaries.Count,
            ConnectedRobots: counters.Connected,
            AwaitingDataRobots: counters.AwaitingData,
            DisconnectedRobots: counters.Disconnected,
            UnconfirmedRobots: counters.Unconfirmed,
            HeldForInspectionCount: counters.HeldForInspection,
            PendingPoiVerificationsCount: poiQueue.Count,
            PendingRouteTestsCount: routeQueue.Count,
            ActiveMapVersionsCount: activeMaps.Count(m => m.IsValid),
            RouteRerunsCount: routeReruns.Count);

        return new TechnicalDashboardDto(now, kpis, actionItems, robotSummaries);
    }

    private TechnicalRobotSummaryDto EvaluateRobot(
        Robot robot,
        FleetTelemetrySnapshot? telemetry,
        MapDeploymentCheck? deployment,
        RobotDiagnosticsSnapshot? diagnostics,
        DateTimeOffset now,
        RobotCounters counters,
        List<TechnicalActionItem> actionItems)
    {
        var connectionStatus = RobotConnectionStatusEvaluator.Evaluate(robot, telemetry, now, fleetSyncSettings);
        counters.RecordConnection(connectionStatus);

        var holdingTourEnded = string.IsNullOrEmpty(robot.CurrentTour?.State) ||
            robot.CurrentTour.State is TourRuntime.Completed or TourRuntime.Cancelled;
        var isHeld = robot.NeedsInspection || (robot.IsHeldForTour && holdingTourEnded);
        if (isHeld)
        {
            counters.HeldForInspection++;
            actionItems.Add(new TechnicalActionItem(
                "HELD_ROBOT",
                "WARNING",
                $"Robot {robot.RobotCode} đang chờ kiểm tra tại chỗ",
                $"Robot bị giữ {(robot.CurrentTour != null ? $"sau Tour {robot.CurrentTour.Name}" : "cần kiểm tra")}. Cần kiểm tra tại chỗ và giải phóng.",
                robot.Id.ToString(),
                $"/technical/robots?robot={robot.Id}"));
        }

        var assignedMapKey = robot.AssignedMapVersion?.MapKey;
        var assignedFrameId = robot.AssignedMapVersion?.FrameId;
        var deployedMapKey = deployment?.MapVersion.MapKey;
        var deployedFrameId = deployment?.MapVersion.FrameId;
        var contextMismatch = HasContextMismatch(assignedMapKey, assignedFrameId, deployedMapKey, deployedFrameId);

        if (contextMismatch)
        {
            actionItems.Add(new TechnicalActionItem(
                "MAP_MISMATCH",
                "WARNING",
                $"Lệch cấu hình bản đồ robot {robot.RobotCode}",
                $"Bản đồ được gán ({assignedMapKey}) khác với bản đồ kiểm tra gần nhất ({deployedMapKey}).",
                robot.Id.ToString(),
                $"/technical/robots?robot={robot.Id}"));
        }

        var syncFresh = telemetry is not null && telemetry.ReceivedAt >= now - fleetSyncSettings.SyncFreshness;
        var diagFresh = diagnostics is not null && diagnostics.ReceivedAt >= now - TimeSpan.FromSeconds(60);

        return new TechnicalRobotSummaryDto(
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
            diagnostics is not null,
            diagFresh,
            diagnostics?.MiniPc?.CpuPercent,
            diagnostics?.MiniPc?.CpuTemperatureCelsius,
            diagnostics?.Sensors?.Lidar?.Status,
            diagnostics?.Sensors?.Imu?.Status,
            robot.IsDispatchEnabled);
    }

    private static bool HasContextMismatch(
        string? assignedMapKey, string? assignedFrameId, string? deployedMapKey, string? deployedFrameId) =>
        !string.IsNullOrEmpty(assignedMapKey) &&
        !string.IsNullOrEmpty(assignedFrameId) &&
        !string.IsNullOrEmpty(deployedMapKey) &&
        !string.IsNullOrEmpty(deployedFrameId) &&
        (!string.Equals(assignedMapKey, deployedMapKey, StringComparison.Ordinal) ||
         !string.Equals(assignedFrameId, deployedFrameId, StringComparison.Ordinal));

    private static void AppendQueueActionItems(
        List<TechnicalActionItem> actionItems,
        int poiQueueCount,
        int routeQueueCount,
        int routeRerunsCount)
    {
        if (poiQueueCount > 0)
        {
            actionItems.Add(new TechnicalActionItem(
                "POI_QUEUE",
                "INFO",
                $"{poiQueueCount} POI đang chờ kiểm chứng kỹ thuật",
                "Có đề xuất POI mới từ nhân viên vận hành đang chờ đo đạc và kiểm tra.",
                null,
                "/technical/poi-import"));
        }

        if (routeQueueCount > 0)
        {
            actionItems.Add(new TechnicalActionItem(
                "ROUTE_QUEUE",
                "INFO",
                $"{routeQueueCount} tuyến đang chờ chạy thử",
                "Có bản sửa đổi tuyến đang chờ xác nhận kỹ thuật và chạy thử trên thực tế.",
                null,
                "/technical/confirmations"));
        }

        if (routeRerunsCount > 0)
        {
            actionItems.Add(new TechnicalActionItem(
                "ROUTE_RERUN",
                "WARNING",
                $"{routeRerunsCount} tuyến cần chạy lại",
                "Lần chạy đạt của các tuyến này đo theo cách cũ nên chưa xếp lịch được. Cần ghi một lần chạy mới.",
                null,
                "/technical/confirmations"));
        }
    }

    private sealed class RobotCounters
    {
        public int Connected { get; private set; }
        public int AwaitingData { get; private set; }
        public int Disconnected { get; private set; }
        public int Unconfirmed { get; private set; }
        public int HeldForInspection { get; set; }

        public void RecordConnection(string status)
        {
            switch (status)
            {
                case RobotConnectionStatusEvaluator.Connected: Connected++; break;
                case RobotConnectionStatusEvaluator.AwaitingData: AwaitingData++; break;
                case RobotConnectionStatusEvaluator.Disconnected: Disconnected++; break;
                case RobotConnectionStatusEvaluator.Unconfirmed: Unconfirmed++; break;
            }
        }
    }
}
