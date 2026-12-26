using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public sealed record RobotHostChangePlan(
    RobotHostUpdate? ReportingRobot,
    IReadOnlyList<RobotHostMoveUpdate> MovedRobots,
    IReadOnlyList<AuditLog> AuditLogs)
{
    public bool HasChanges => ReportingRobot is not null || MovedRobots.Count > 0 || AuditLogs.Count > 0;
}
