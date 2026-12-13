using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetRobotDiagnostics;

public sealed class GetRobotDiagnosticsQueryHandler(
    IPhysicalRobotRepository robotRepository,
    IFleetTelemetryStore telemetryStore,
    IRobotDiagnosticsStore diagnosticsStore,
    FleetSyncSettings fleetSyncSettings,
    TimeProvider clock) : IRequestHandler<GetRobotDiagnosticsQuery, RobotDiagnosticsDetailDto>
{
    public async Task<RobotDiagnosticsDetailDto> Handle(
        GetRobotDiagnosticsQuery request,
        CancellationToken cancellationToken)
    {
        var robots = await robotRepository.ListPhysicalRobotsAsync(cancellationToken);
        var robot = robots.FirstOrDefault(r => string.Equals(r.RobotCode, request.RobotCode, StringComparison.OrdinalIgnoreCase))
            ?? throw new NotFoundException($"Robot with code '{request.RobotCode}' was not found.");

        var deploymentChecks = await robotRepository.ListLatestDeploymentChecksAsync(cancellationToken);
        var latestDeployment = deploymentChecks.FirstOrDefault(d => d.RobotId == robot.Id);

        var telemetrySnapshot = telemetryStore.GetLatest()
            .FirstOrDefault(s => string.Equals(s.Robot.RobotCode, robot.RobotCode, StringComparison.OrdinalIgnoreCase));

        var diagnosticsSnapshot = diagnosticsStore.GetLatest(robot.RobotCode);

        var now = clock.GetUtcNow();

        var lastRejected = FleetConnectionStatus.LastRejected(robot, telemetrySnapshot,
            telemetryStore.GetLatestRejected(robot.RobotCode), now, fleetSyncSettings);
        var connectionStatus = FleetConnectionStatus.Of(robot, telemetrySnapshot, lastRejected, now, fleetSyncSettings);

        var telemetryFresh = telemetrySnapshot is not null &&
            telemetrySnapshot.ReceivedAt >= now - fleetSyncSettings.SyncFreshness;

        var diagnosticsFresh = diagnosticsSnapshot is not null &&
            diagnosticsSnapshot.ReceivedAt >= now - TimeSpan.FromSeconds(60);

        // ADR-0082: the planned path is held to the pose freshness window, like the Staff projection does.
        var plannedPath = telemetrySnapshot?.PlannedPath;
        var plannedPathAge = plannedPath is null
            ? (double?)null
            : Math.Max(0, (now - plannedPath.CapturedAt).TotalSeconds);
        var plannedPathFresh = plannedPathAge is { } pathAge && pathAge <= fleetSyncSettings.PoseFreshness.TotalSeconds;

        var movedTo = robot.HostMovedToRobot
            ?? (robot.HostMovedToRobotId is { } movedId ? robots.FirstOrDefault(r => r.Id == movedId) : null);

        return new RobotDiagnosticsDetailDto(
            robot.RobotCode,
            robot.DisplayName,
            connectionStatus,
            robot.AssignedMapVersion?.MapKey,
            robot.AssignedMapVersion?.FrameId,
            robot.AssignedMapVersion?.AreaKeyNavigation.DisplayName,
            robot.AssignedMapVersion?.VersionNumber,
            latestDeployment?.MapVersion.MapKey,
            latestDeployment?.MapVersion.FrameId,
            latestDeployment is null ? null : latestDeployment.LocalizationPassed && latestDeployment.DisplayPassed,
            robot.NeedsInspection,
            robot.CurrentTour?.Name,
            robot.CurrentTour?.State,
            telemetrySnapshot?.ReceivedAt,
            telemetryFresh,
            telemetrySnapshot?.Report.Pose,
            telemetrySnapshot?.Report.BatteryPercent,
            telemetrySnapshot?.Report.Status,
            telemetrySnapshot?.Report.Localized,
            telemetrySnapshot?.Report.MotionReady,
            telemetrySnapshot?.Report.FaultCode,
            diagnosticsSnapshot?.ReceivedAt,
            diagnosticsFresh,
            diagnosticsSnapshot?.MiniPc,
            diagnosticsSnapshot?.Ros2,
            diagnosticsSnapshot?.Sensors,
            robot.IsDispatchEnabled,
            lastRejected,
            robot.LastHostId,
            robot.LastHostname,
            robot.HostSeenAt,
            robot.HostMovedToRobotId,
            movedTo?.RobotCode,
            movedTo?.DisplayName,
            robot.HostMovedAt,
            plannedPath,
            plannedPathAge,
            plannedPathFresh);
    }
}
