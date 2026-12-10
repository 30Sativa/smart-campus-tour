using System.Globalization;
using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>The robot assigned to a map version, with its readiness; one area holds at most one robot.</summary>
public static class MapRunningRobot
{
    public static RunningRobotView? ForMap(MapVersion map, IReadOnlyCollection<Robot> assignedRobots,
        IReadOnlyCollection<MapDeploymentCheck> latestChecks, IReadOnlyList<FleetTelemetrySnapshot> telemetry,
        DateTimeOffset now, FleetSyncSettings settings)
    {
        var robot = assignedRobots.Where(item => item.AssignedMapVersionId == map.Id)
            .OrderBy(item => item.RobotCode, StringComparer.Ordinal).FirstOrDefault();
        if (robot is null) return null;
        var latest = latestChecks.Where(check => check.RobotId == robot.Id)
            .OrderByDescending(check => check.CheckedAt).ThenByDescending(check => check.Id).FirstOrDefault();
        var snapshot = telemetry.FirstOrDefault(item => string.Equals(item.Robot.RobotCode, robot.RobotCode, StringComparison.Ordinal));
        return new(robot.Id, robot.RobotCode, robot.DisplayName, RobotMapReadiness.ToView(robot, latest,
            RobotMapReadiness.IsReportingOnAssignedMap(robot, snapshot, now, settings)));
    }
}
