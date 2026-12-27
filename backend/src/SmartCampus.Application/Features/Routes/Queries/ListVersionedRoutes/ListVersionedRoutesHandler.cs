using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Queries.ListVersionedRoutes;

public sealed class ListVersionedRoutesHandler(IRouteRevisionRepository repository, IPhysicalRobotRepository robotRepository,
    TourScheduleSettings schedule)
    : IRequestHandler<ListVersionedRoutesQuery, PagedResult<RouteRevisionView>>
{
    public async Task<PagedResult<RouteRevisionView>> Handle(ListVersionedRoutesQuery query, CancellationToken ct)
    {
        var page = await repository.ListCurrentRevisionIdsAsync(
            string.IsNullOrWhiteSpace(query.Search) ? null : query.Search.Trim(), query.MapVersionId,
            query.Sort, query.Page, query.Size, ct, query.IsActive);
        var items = new List<RouteRevisionView>(page.Items.Count);
        if (page.Items.Count == 0) return new PagedResult<RouteRevisionView>(items, page.Page, page.PageSize, page.TotalItems);
        // D1: the Tour form locks a route no robot can run. Robots and their newest checks are read once for the page.
        var robots = (await robotRepository.ListPhysicalRobotsAsync(ct)).Where(robot => !robot.IsDeactivated).ToArray();
        var latestChecks = (await robotRepository.ListLatestDeploymentChecksAsync(ct)).ToDictionary(check => check.RobotId);
        var maps = new Dictionary<Guid, MapVersion?>();
        foreach (var revisionId in page.Items)
        {
            var revision = await repository.FindRevisionAsync(revisionId, ct)
                ?? throw new InvalidOperationException("The current route revision disappeared while listing routes.");
            var view = await RouteRevisionMapper.Load(repository, revision.RouteId, revision.Id, false, ct, schedule);
            if (!maps.TryGetValue(revision.MapVersionId, out var map))
                maps[revision.MapVersionId] = map = await repository.GetMapAsync(revision.MapVersionId, ct);
            var hasReadyRobot = map is not null && robots.Any(robot =>
                TourTarget.RobotBlockReason(robot, latestChecks.GetValueOrDefault(robot.Id), map, revision) is null);
            items.Add(view with
            {
                HasReadyRobot = hasReadyRobot,
                MapAreaName = view.MapAreaName ?? map?.AreaKeyNavigation?.DisplayName,
                MapVersionNumber = view.MapVersionNumber ?? map?.VersionNumber
            });
        }
        return new PagedResult<RouteRevisionView>(items, page.Page, page.PageSize, page.TotalItems);
    }
}
