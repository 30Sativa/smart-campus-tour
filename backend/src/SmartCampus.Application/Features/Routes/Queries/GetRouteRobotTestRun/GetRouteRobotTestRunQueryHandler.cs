using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Queries.GetRouteRobotTestRun;

public sealed class GetRouteRobotTestRunQueryHandler(IRouteRobotTestRepository runs, IRouteRevisionRepository revisions)
    : IRequestHandler<GetRouteRobotTestRunQuery, RouteRobotTestRunView>
{
    public async Task<RouteRobotTestRunView> Handle(GetRouteRobotTestRunQuery query, CancellationToken ct)
    {
        var run = await runs.FindRunAsync(query.RunId, ct) ?? throw new NotFoundException("Route test run", query.RunId);
        return RouteRobotTestRunMapper.ToView(run, await revisions.GetStopsAsync(run.RouteRevisionId, ct));
    }
}
