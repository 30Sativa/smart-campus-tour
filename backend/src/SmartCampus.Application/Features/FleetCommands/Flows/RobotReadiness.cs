using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

internal static class RobotReadiness
{
    /// <summary>
    /// The robot was checked up to one accept window before this poll; it may have lost its position or been stopped since.
    /// Judged from the report that already passed the stream check. A GoTo left undelivered is the sweeper's to expire.
    /// </summary>
    public static bool CanTake(FleetTelemetryReport report, RobotCommand goTo) =>
        report.Localized == true && report.MotionReady == true && report.Status == "IDLE" &&
        report.MapKey == goTo.MapKey && report.FrameId == goTo.FrameId;
}
