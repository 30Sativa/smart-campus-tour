namespace SmartCampus.Application.Common.Abstractions.Persistence;

public sealed record RobotHostMoveUpdate(
    Guid RobotId,
    Guid MovedToRobotId,
    DateTimeOffset MovedAt);
