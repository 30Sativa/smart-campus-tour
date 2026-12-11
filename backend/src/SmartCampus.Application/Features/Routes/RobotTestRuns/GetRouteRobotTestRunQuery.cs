using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Routes;

/// <summary>ADR-0098: one route test run with its legs.</summary>
public sealed record GetRouteRobotTestRunQuery(Guid RunId) : IRequest<RouteRobotTestRunView>;

public sealed class GetRouteRobotTestRunQueryHandler(IRouteRobotTestRepository runs, IRouteRevisionRepository revisions)
    : IRequestHandler<GetRouteRobotTestRunQuery, RouteRobotTestRunView>
{
    public async Task<RouteRobotTestRunView> Handle(GetRouteRobotTestRunQuery query, CancellationToken ct)
    {
        var run = await runs.FindRunAsync(query.RunId, ct) ?? throw new NotFoundException("Route test run", query.RunId);
        return RouteRobotTestRunMapper.ToView(run, await revisions.GetStopsAsync(run.RouteRevisionId, ct));
    }
}
