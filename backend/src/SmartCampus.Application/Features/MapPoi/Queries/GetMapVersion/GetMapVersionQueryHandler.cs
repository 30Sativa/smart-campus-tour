using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapVersion;

public sealed class GetMapVersionQueryHandler(IMapVersionRepository repository, MapPoiSettings settings, Routes.RouteRuleSettings routeRules,
    IFleetTelemetryStore telemetryStore, FleetSyncSettings fleetSyncSettings, TimeProvider timeProvider,
    IMapVersionModelRepository models)
    : IRequestHandler<GetMapVersionQuery, MapVersionListItem>
{
    public async Task<MapVersionListItem> Handle(GetMapVersionQuery query, CancellationToken ct)
    {
        var map = await repository.FindMapVersionAsync(query.Id, false, ct)
            ?? throw new NotFoundException("Map version", query.Id);
        var eligibility = (await MapPreparationEligibility.LoadAsync(repository, map, ct)).WithRetirement(map);
        var currentDeployments = await repository.ListLatestDeploymentChecksForPhysicalRobotsAsync(ct);
        var assignedRobots = await repository.ListAssignedPhysicalRobotsAsync(ct);
        var activeModels = await models.ListActiveAsync([map.Id], ct);
        return new(MapPoiReadModelMapper.ToMapView(map, map.AreaKeyNavigation.DisplayName),
            eligibility.LatestDeployment is null ? null : MapPoiReadModelMapper.ToDeploymentView(eligibility.LatestDeployment), eligibility.TechnicalCheckStatus,
            eligibility.CanUseForPoiPreparation, eligibility.BlockReasonCode, eligibility.BlockReason,
            eligibility.Evidence is null ? null : MapPoiReadModelMapper.ToDeploymentView(eligibility.Evidence),
            MapCurrentlyDeployedOn.ForMap(map, currentDeployments), settings.PoiClearanceMeters,
            routeRules.MinStops, routeRules.MinStopSeparationMeters,
            MapRunningRobot.ForMap(map, assignedRobots, currentDeployments,
                telemetryStore.GetLatest(), timeProvider.GetUtcNow(), fleetSyncSettings),
            routeRules.NarrationCharsPerSecond,
            eligibility.LatestPassedDeployment is null ? null : MapPoiReadModelMapper.ToLatestPassedDeploymentView(eligibility.LatestPassedDeployment),
            MapVersionListItem.AssignedTo(map.Id, assignedRobots),
            activeModels.TryGetValue(map.Id, out var model) ? MapVersionModels.ToView(model) : null);
    }
}
