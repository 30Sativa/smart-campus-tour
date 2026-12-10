using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed class ListRobotCredentialAuditQueryHandler(IPhysicalRobotCredentialManager manager)
    : IRequestHandler<ListRobotCredentialAuditQuery, PagedResult<RobotCredentialAuditEntry>>
{
    public Task<PagedResult<RobotCredentialAuditEntry>> Handle(ListRobotCredentialAuditQuery query, CancellationToken ct) =>
        manager.ListAuditAsync(new RobotCredentialAuditFilter(query.Action,
            string.IsNullOrWhiteSpace(query.RobotCode) ? null : query.RobotCode.Trim(),
            query.ActorUserId, query.From, query.To, query.Page), ct);
}
