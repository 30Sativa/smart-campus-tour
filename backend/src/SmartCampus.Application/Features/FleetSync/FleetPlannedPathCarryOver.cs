using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.FleetSync;

/// <summary>
/// ADR-0082: the robot leaves an unchanged planned path out of its reports, so a report without one keeps the path
/// already held while the stream, the leg and NAVIGATING stay the same. The carried path keeps its own capturedAt,
/// so it still goes stale on the pose freshness window when the robot stops sending it.
/// </summary>
public static class FleetPlannedPathCarryOver
{
    public static FleetTelemetrySnapshot Apply(FleetTelemetrySnapshot? current, FleetTelemetrySnapshot incoming)
    {
        var report = incoming.Report;
        if (report.PlannedPath is not null || current?.PlannedPath is null)
            return incoming;

        var previous = current.Report;
        var sameLeg = report.StreamId == previous.StreamId &&
            report.Status == "NAVIGATING" &&
            previous.Status == "NAVIGATING" &&
            report.LegId is not null &&
            report.LegId == previous.LegId;
        return sameLeg ? incoming with { CarriedPlannedPath = current.PlannedPath } : incoming;
    }
}
