using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record ListVersionedRoutesQuery(string? Search, Guid? MapVersionId, int Page = 1,
    int Size = 20, string Sort = "name", bool? IsActive = null) : IQuery<PagedResult<RouteRevisionView>>;

public sealed class ListVersionedRoutesValidator : AbstractValidator<ListVersionedRoutesQuery>
{
    public ListVersionedRoutesValidator()
    {
        RuleFor(query => query.Page).GreaterThan(0).LessThanOrEqualTo(1_000_000);
        RuleFor(query => query.Size).InclusiveBetween(1, 100);
        RuleFor(query => query.Search).MaximumLength(200);
        RuleFor(query => query.Sort).Must(sort => sort is "name" or "-name" or "createdAt" or "-createdAt");
    }
}

public sealed class ListVersionedRoutesHandler(IRouteRevisionRepository repository, IPhysicalRobotRepository robotRepository,
    Tours.TourScheduleSettings schedule)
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
                Tours.TourTarget.RobotBlockReason(robot, latestChecks.GetValueOrDefault(robot.Id), map, revision) is null);
            items.Add(view with { HasReadyRobot = hasReadyRobot });
        }
        return new PagedResult<RouteRevisionView>(items, page.Page, page.PageSize, page.TotalItems);
    }
}
