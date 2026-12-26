using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteScheduledTours;

public sealed class ListRouteScheduledToursHandler(IRouteRevisionRepository repo)
    : IRequestHandler<ListRouteScheduledToursQuery, IReadOnlyList<RouteScheduledTourView>>
{
    public async Task<IReadOnlyList<RouteScheduledTourView>> Handle(ListRouteScheduledToursQuery query, CancellationToken ct)
    {
        _ = await repo.FindRouteAsync(query.RouteId, ct) ?? throw new NotFoundException("Không tìm thấy tuyến.");
        return await repo.ListScheduledToursAsync(query.RouteId, ct);
    }
}
