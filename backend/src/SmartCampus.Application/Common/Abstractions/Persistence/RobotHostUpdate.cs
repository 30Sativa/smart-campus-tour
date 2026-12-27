namespace SmartCampus.Application.Common.Abstractions.Persistence;

public sealed record RobotHostUpdate(
    Guid RobotId,
    string? LastHostId,
    string? LastHostname,
    DateTimeOffset HostSeenAt,
    bool ClearHostMoved);
