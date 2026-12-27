using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.Tours.Scheduling;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionRobotTestRuns;

public sealed class ListRouteRevisionRobotTestRunsQueryHandler(
    IRouteRevisionRepository revisions,
    IRouteRobotTestRepository runs,
    RobotRunSources robotSources,
    FleetCommandSettings settings,
    TourScheduleSettings schedule,
    TimeProvider clock)
    : IRequestHandler<ListRouteRevisionRobotTestRunsQuery, RouteRevisionRobotTestRunsView>
{
    public async Task<RouteRevisionRobotTestRunsView> Handle(ListRouteRevisionRobotTestRunsQuery query, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(query.RouteRevisionId, ct)
            ?? throw new NotFoundException("Route revision", query.RouteRevisionId);
        var ready = await RouteRobotTestPreconditions.EvaluateAsync(revisions, robotSources, revision, settings,
            schedule.EstimatedSpeedMetersPerSecond, clock.GetUtcNow(),
            lockRobot: false, ct);
        var history = await runs.ListRunsForRevisionAsync(revision.Id, ct);
        return new RouteRevisionRobotTestRunsView(revision.Id, ready.CanStart, ready.BlockerCode, ready.BlockerMessage, ready.UnverifiedPois,
            ready.Robot?.Id, ready.Robot?.RobotCode, ready.Robot?.DisplayName, ready.MapAreaName, ready.Map.VersionNumber,
            history.Select(run => RouteRobotTestRunMapper.ToView(run, ready.Stops, proposalByPoiRevision: ready.ProposalByPoiRevision)).ToArray());
    }
}
