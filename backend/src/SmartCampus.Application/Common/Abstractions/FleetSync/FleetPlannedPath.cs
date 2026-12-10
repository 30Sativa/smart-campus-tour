namespace SmartCampus.Application.Common.Abstractions.FleetSync;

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
