using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapVersions;

public sealed class ListMapVersionsQueryHandler(IMapVersionRepository repository, MapPoiSettings settings, Routes.RouteRuleSettings routeRules,
    IFleetTelemetryStore telemetryStore, FleetSyncSettings fleetSyncSettings, TimeProvider timeProvider,
    IMapVersionModelRepository models)
    : IRequestHandler<ListMapVersionsQuery, IReadOnlyList<MapVersionListItem>>
{
    public async Task<IReadOnlyList<MapVersionListItem>> Handle(ListMapVersionsQuery query, CancellationToken ct)
    {
        if (query.Take is < 1 or > 100) throw new FluentValidation.ValidationException("Take must be between 1 and 100.");
        var maps = await repository.ListMapVersionsAsync(query.AreaKey, query.Take, query.IncludeRetired, ct);
        var currentDeployments = await repository.ListLatestDeploymentChecksForPhysicalRobotsAsync(ct);
        var assignedRobots = await repository.ListAssignedPhysicalRobotsAsync(ct);
        var activeModels = await models.ListActiveAsync(maps.Select(map => map.Id).ToArray(), ct);
        var telemetry = telemetryStore.GetLatest();
        var now = timeProvider.GetUtcNow();
        var result = new List<MapVersionListItem>(maps.Count);
        foreach (var map in maps)
        {
            var eligibility = (await MapPreparationEligibility.LoadAsync(repository, map, ct)).WithRetirement(map);
            result.Add(new(MapPoiReadModelMapper.ToMapView(map, map.AreaKeyNavigation.DisplayName),
                eligibility.LatestDeployment is null ? null : MapPoiReadModelMapper.ToDeploymentView(eligibility.LatestDeployment), eligibility.TechnicalCheckStatus,
                eligibility.CanUseForPoiPreparation, eligibility.BlockReasonCode, eligibility.BlockReason,
                eligibility.Evidence is null ? null : MapPoiReadModelMapper.ToDeploymentView(eligibility.Evidence),
                MapCurrentlyDeployedOn.ForMap(map, currentDeployments), settings.PoiClearanceMeters,
                routeRules.MinStops, routeRules.MinStopSeparationMeters,
                MapRunningRobot.ForMap(map, assignedRobots, currentDeployments, telemetry, now, fleetSyncSettings),
                routeRules.NarrationCharsPerSecond,
                eligibility.LatestPassedDeployment is null ? null : MapPoiReadModelMapper.ToLatestPassedDeploymentView(eligibility.LatestPassedDeployment),
                MapVersionListItem.AssignedTo(map.Id, assignedRobots),
                activeModels.TryGetValue(map.Id, out var model) ? MapVersionModels.ToView(model) : null));
        }
        return result;
    }
}
