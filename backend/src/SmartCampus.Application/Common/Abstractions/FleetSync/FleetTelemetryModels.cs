namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record FleetPose(double X, double Y, double Yaw, DateTimeOffset CapturedAt);

public sealed record FleetPathPoint(double X, double Y);

/// <summary>
/// The robot's Nav2 planned path of its active goal, display only (ADR-0082). Points compare by value, so a retried
/// report with the same path stays equal to the stored one and is still answered as a duplicate.
/// </summary>
public sealed record FleetPlannedPath(DateTimeOffset CapturedAt, IReadOnlyList<FleetPathPoint> Points)
{
    public bool Equals(FleetPlannedPath? other) =>
        other is not null && CapturedAt.Equals(other.CapturedAt) && Points.SequenceEqual(other.Points);

    public override int GetHashCode()
    {
        var hash = new HashCode();
        hash.Add(CapturedAt);
        foreach (var point in Points)
            hash.Add(point);
        return hash.ToHashCode();
    }
}

public sealed record FleetTelemetryReport(
    string RobotId,
    Guid StreamId,
    long Seq,
    DateTimeOffset ReportedAt,
    string MapKey,
    string FrameId,
    FleetPose? Pose,
    string Status,
    Guid? LegId,
    bool? Localized,
    bool? MotionReady,
    string? FaultCode,
    double? BatteryPercent,
    FleetPlannedPath? PlannedPath = null);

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
