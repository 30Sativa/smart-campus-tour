namespace SmartCampus.Api.Controllers.Contracts;

public sealed record StaffRobotConnectionStatus(
    Guid Id, string RobotCode, string? DisplayName, string ConnectionStatus, DateTimeOffset? LastSyncReceivedAt);
