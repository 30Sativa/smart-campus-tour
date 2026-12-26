using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>
/// Where the robot conditions are read. Reservations, route test runs and telemetry are optional, so a caller built without them (old
/// tests) still applies the other conditions.
/// </summary>
public sealed record RobotRunSources(IPoiCheckRunRepository Robots, ITourManagementRepository? Tours = null,
    IRouteRobotTestRepository? RouteTests = null, IFleetTelemetryStore? Telemetry = null);
