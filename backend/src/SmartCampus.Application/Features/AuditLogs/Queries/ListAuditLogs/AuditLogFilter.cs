namespace SmartCampus.Application.Features.AuditLogs.Queries.ListAuditLogs;

public sealed record AuditLogFilter(string? Action, string? Actor, DateTimeOffset? From, DateTimeOffset? To, int Page, int Size);
