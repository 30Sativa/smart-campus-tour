using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>Where <see cref="RobotRunEligibility"/> reads the robot conditions; one scoped service, so no caller can leave one out.</summary>
public sealed record RobotRunSources(IPhysicalRobotRepository Robots, IPoiCheckRunRepository PoiChecks, IRobotCommandRepository Commands, ITourManagementRepository Tours,
    IRouteRobotTestRepository RouteTests, IFleetTelemetryStore Telemetry);
