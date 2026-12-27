using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

public sealed class ListRobotAffectedToursQueryHandler(IRobotLifecycleManager manager)
    : IRequestHandler<ListRobotAffectedToursQuery, IReadOnlyList<RobotAffectedTour>>
{
    public Task<IReadOnlyList<RobotAffectedTour>> Handle(ListRobotAffectedToursQuery query, CancellationToken ct) =>
        manager.ListAffectedToursAsync(query.RobotId, query.MapVersionId, ct);
}
