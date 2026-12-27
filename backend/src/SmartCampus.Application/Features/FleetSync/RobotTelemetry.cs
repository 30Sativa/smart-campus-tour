using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.FleetSync;

internal static class RobotTelemetry
{
    public static FleetTelemetrySnapshot? Latest(IFleetTelemetryStore telemetry, string? robotCode) =>
        telemetry.GetLatest().FirstOrDefault(item => string.Equals(item.Robot.RobotCode, robotCode, StringComparison.Ordinal));
}
