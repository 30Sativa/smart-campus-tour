namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>
/// When each robot last polled the Fleet Commands queue with its current key (ADR-0092 start gate). Kept in memory per API
/// instance, like telemetry: never written to dbo.Robots (a write per poll would bump Robots.RowVersion every second) and
/// empty after an API restart until the robot polls again, within seconds.
/// </summary>
public interface IRobotCommandPollTracker
{
    void Record(Guid robotId, DateTimeOffset polledAt);

    DateTimeOffset? LastPollAt(Guid robotId);
}
