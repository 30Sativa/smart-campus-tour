namespace SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;

public sealed record RobotMapLoadStatusView(
    string State,
    Guid? LoadedMapVersionId,
    string? LoadedPackageSha256,
    DateTimeOffset? MapLoadedAt,
    Guid? OpenCommandId,
    string? OpenCommandState,
    string? LastErrorCode,
    DateTimeOffset? LastErrorAt,
    bool MatchesAssignedMap,
    // The robot reports a position on the assigned map after the load: a report without a pose (Nav2 on, initial pose not
    // set yet) does not count.
    bool ReportingAfterLoad,
    // When the open LoadMap reached the robot; null while it waits PENDING for the robot's next poll.
    DateTimeOffset? OpenCommandDeliveredAt = null);
