using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.AuditLogs;

public sealed class ListAuditLogsQueryHandler(IAuditLogReader reader)
    : IRequestHandler<ListAuditLogsQuery, PagedResult<AuditLogEntry>>
{
    public Task<PagedResult<AuditLogEntry>> Handle(ListAuditLogsQuery query, CancellationToken ct) =>
        reader.ListAsync(query.Filter, ct);
}
