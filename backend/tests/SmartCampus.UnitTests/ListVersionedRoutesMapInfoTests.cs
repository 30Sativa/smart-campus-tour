using System.Reflection;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.ListVersionedRoutes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class ListVersionedRoutesMapInfoTests
{
    [Fact]
    public async Task Lists_route_with_map_area_name_version_number_and_ready_robot_flag()
    {
        var mapId = Guid.NewGuid();
        var routeId = Guid.NewGuid();
        var revisionId = Guid.NewGuid();
        var area = new MapArea { AreaKey = "thu-vien", DisplayName = "Thư viện" };
        var map = new MapVersion
        {
            Id = mapId,
            AreaKey = area.AreaKey,
            AreaKeyNavigation = area,
            VersionNumber = 2,
            MapKey = "thu-vien-v2",
            PackageSha256 = new byte[32]
        };
        var route = new Route { Id = routeId, IsActive = true };
        var revision = new RouteRevision
        {
            Id = revisionId,
            RouteId = routeId,
            RevisionNumber = 1,
            Name = "Tuyến Thư viện",
            MapVersionId = mapId,
            MapPackageSha256 = new byte[32],
            EndMode = "LAST_POI",
            NavigationFingerprint = new byte[32]
        };

        var routeRepo = Proxy<IRouteRevisionRepository>(method => method.Name switch
        {
            nameof(IRouteRevisionRepository.ListCurrentRevisionIdsAsync) => Task.FromResult(
                new PagedResult<Guid>([revisionId], 1, 100, 1)),
            nameof(IRouteRevisionRepository.FindRevisionAsync) => Task.FromResult<RouteRevision?>(revision),
            nameof(IRouteRevisionRepository.FindRouteAsync) => Task.FromResult<Route?>(route),
            nameof(IRouteRevisionRepository.GetMapAsync) => Task.FromResult<MapVersion?>(map),
            nameof(IRouteRevisionRepository.GetStopsAsync) => Task.FromResult<IReadOnlyList<RouteRevisionStop>>([]),
            nameof(IRouteRevisionRepository.GetApprovedNarrationsAsync) => Task.FromResult<IReadOnlyList<PoiNarrationRevision>>([]),
            nameof(IRouteRevisionRepository.FindPoiProposalsAsync) => Task.FromResult<IReadOnlyList<PoiProposal>>([]),
            nameof(IRouteRevisionRepository.GetSubmissionsAsync) => Task.FromResult<IReadOnlyList<RouteRevisionSubmission>>([new()]),
            nameof(IRouteRevisionRepository.GetTestRunsForRouteAsync) => Task.FromResult<IReadOnlyList<RouteTestRun>>([]),
            nameof(IRouteRevisionRepository.GetRevisionsAsync) => Task.FromResult<IReadOnlyList<RouteRevision>>([revision]),
            nameof(IRouteRevisionRepository.ListScheduledToursAsync) => Task.FromResult<IReadOnlyList<RouteScheduledTourView>>([]),
            nameof(IRouteRevisionRepository.ListReturnsAsync) => Task.FromResult<IReadOnlyList<RouteRevisionReturn>>([]),
            nameof(IRouteRevisionRepository.ListRouteTourNamesAsync) => Task.FromResult<IReadOnlyList<string>>([]),
            _ => throw new NotImplementedException(method.Name)
        });
        var robotRepo = Proxy<IPhysicalRobotRepository>(method => method.Name switch
        {
            nameof(IPhysicalRobotRepository.ListPhysicalRobotsAsync) => Task.FromResult<IReadOnlyList<Robot>>([]),
            nameof(IPhysicalRobotRepository.ListLatestDeploymentChecksAsync) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]),
            _ => throw new NotImplementedException(method.Name)
        });

        var handler = new ListVersionedRoutesHandler(routeRepo, robotRepo, TourShiftsFixture.Settings);
        var result = await handler.Handle(new ListVersionedRoutesQuery(null, null, 1, 100, "name", true), default);

        var item = Assert.Single(result.Items);
        Assert.Equal("Thư viện", item.MapAreaName);
        Assert.Equal(2, item.MapVersionNumber);
        Assert.False(item.HasReadyRobot);
    }

    private static T Proxy<T>(Func<MethodInfo, object?> handle) where T : class =>
        DispatchProxy.Create<T, MethodProxy>() is var proxy && proxy is MethodProxy handler
            ? (handler.Set(handle) as T)! : throw new InvalidOperationException();

    public class MethodProxy : DispatchProxy
    {
        private Func<MethodInfo, object?> handle = null!;
        public MethodProxy Set(Func<MethodInfo, object?> fn) { handle = fn; return this; }
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => handle(targetMethod!);
    }
}
