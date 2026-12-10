namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record FleetTelemetrySnapshot(
    FleetRobotIdentity Robot,
    FleetTelemetryReport Report,
    DateTimeOffset ReceivedAt)
{
    /// <summary>
    /// A path carried over from an earlier report of the same NAVIGATING leg, for a report that left it out
    /// (ADR-0082). Kept beside the report so a retried report still compares equal to the stored one.
    /// </summary>
    public FleetPlannedPath? CarriedPlannedPath { get; init; }

    /// <summary>The planned path shown for this robot: the report's own, else the carried one.</summary>
    public FleetPlannedPath? PlannedPath => Report.PlannedPath ?? CarriedPlannedPath;
}
