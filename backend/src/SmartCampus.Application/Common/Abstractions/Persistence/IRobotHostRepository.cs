using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public sealed record RobotHostUpdate(
    Guid RobotId,
    string? LastHostId,
    string? LastHostname,
    DateTimeOffset HostSeenAt,
    bool ClearHostMoved);

public sealed record RobotHostMoveUpdate(
    Guid RobotId,
    Guid MovedToRobotId,
    DateTimeOffset MovedAt);

public sealed record RobotHostChangePlan(
    RobotHostUpdate? ReportingRobot,
    IReadOnlyList<RobotHostMoveUpdate> MovedRobots,
    IReadOnlyList<AuditLog> AuditLogs)
{
    public bool HasChanges => ReportingRobot is not null || MovedRobots.Count > 0 || AuditLogs.Count > 0;
}

public interface IRobotHostRepository
{
    Task RecordAsync(
        string robotCode,
        NormalizedRobotHostIdentity identity,
        DateTimeOffset seenAt,
        string source,
        Func<Robot, IReadOnlyList<Robot>, RobotHostChangePlan> planChanges,
        CancellationToken cancellationToken);
}
