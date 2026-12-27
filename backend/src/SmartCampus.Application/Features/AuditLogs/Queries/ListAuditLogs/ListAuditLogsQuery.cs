using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.AuditLogs.Queries.ListAuditLogs;

public sealed record ListAuditLogsQuery(AuditLogFilter Filter) : IQuery<PagedResult<AuditLogEntry>>;
