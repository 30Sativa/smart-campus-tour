using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;

namespace SmartCampus.Application.Features.Routes;

/// <summary>ADR-0098: whether a route test run can start on the revision now (the start conditions, without locks) and its runs.</summary>
public sealed record ListRouteRevisionRobotTestRunsQuery(Guid RouteRevisionId) : IRequest<RouteRevisionRobotTestRunsView>;

public sealed class ListRouteRevisionRobotTestRunsQueryHandler(
    IRouteRevisionRepository revisions,
    IPoiCheckRunRepository robots,
    IRouteRobotTestRepository runs,
    FleetCommandSettings settings,
    TimeProvider clock,
    ITourManagementRepository? tours = null,
    Tours.TourScheduleSettings? schedule = null,
    IFleetTelemetryStore? telemetry = null)
    : IRequestHandler<ListRouteRevisionRobotTestRunsQuery, RouteRevisionRobotTestRunsView>
{
    public async Task<RouteRevisionRobotTestRunsView> Handle(ListRouteRevisionRobotTestRunsQuery query, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(query.RouteRevisionId, ct)
            ?? throw new NotFoundException("Route revision", query.RouteRevisionId);
        var ready = await RouteRobotTestPreconditions.EvaluateAsync(revisions, new RobotRunSources(robots, tours, runs, telemetry), revision, settings,
            schedule?.EstimatedSpeedMetersPerSecond ?? Tours.TourScheduleSettings.DefaultEstimatedSpeedMetersPerSecond, clock.GetUtcNow(),
            lockRobot: false, ct);
        var history = await runs.ListRunsForRevisionAsync(revision.Id, ct);
        return new RouteRevisionRobotTestRunsView(revision.Id, ready.CanStart, ready.BlockerCode, ready.BlockerMessage, ready.UnverifiedPois,
            ready.Robot?.Id, ready.Robot?.RobotCode, ready.Robot?.DisplayName, ready.MapAreaName, ready.Map.VersionNumber,
            history.Select(run => RouteRobotTestRunMapper.ToView(run, ready.Stops, proposalByPoiRevision: ready.ProposalByPoiRevision)).ToArray());
    }
}
