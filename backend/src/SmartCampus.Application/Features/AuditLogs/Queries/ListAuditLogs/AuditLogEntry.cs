namespace SmartCampus.Application.Features.AuditLogs.Queries.ListAuditLogs;

public sealed record AuditLogEntry(long Id, DateTimeOffset OccurredAt, string Action, string EntityType, string EntityId,
    Guid? ActorUserId, string? ActorName, Guid? TourId, string? TourName, string? RobotCode, string? ResultCode,
    string? RouteName = null, DateTimeOffset? RouteRevisionSavedAt = null);
