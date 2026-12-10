using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ListRobotAffectedToursQueryHandler(IRobotLifecycleManager manager)
    : IRequestHandler<ListRobotAffectedToursQuery, IReadOnlyList<RobotAffectedTour>>
{
    public Task<IReadOnlyList<RobotAffectedTour>> Handle(ListRobotAffectedToursQuery query, CancellationToken ct) =>
        manager.ListAffectedToursAsync(query.RobotId, query.MapVersionId, ct);
}
