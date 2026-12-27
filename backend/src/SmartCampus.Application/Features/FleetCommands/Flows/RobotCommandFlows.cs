using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>Which flow owns a command, and the order poll asks them in. A new command family is added here and nowhere else.</summary>
public sealed class RobotCommandFlows(MappingCommandFlow mapping, LoadMapCommandFlow loadMap, NavCommandFlow nav,
    RunCommandFlow<PoiCheckRunProgress> poiCheck, RunCommandFlow<RouteRobotTestProgress> routeTest, TourCommandFlow tour)
{
    /// <summary>Before the stream check. Mapping goes first: it may queue the StartMapping that follows an unload.</summary>
    public IReadOnlyList<IRobotConfigurationFlow> Configuration { get; } = [mapping, loadMap, nav];

    /// <summary>After the stream check.</summary>
    public IReadOnlyList<IRobotMovementFlow> Movement { get; } = [poiCheck, routeTest, tour];

    public IRobotCommandFlow Of(RobotCommand command) => command.Kind switch
    {
        RobotCommandKinds.StartMapping or RobotCommandKinds.StopMapping => mapping,
        RobotCommandKinds.LoadMap => loadMap,
        RobotCommandKinds.StartNav or RobotCommandKinds.StopNav or RobotCommandKinds.SetInitialPose => nav,
        _ => command.Purpose switch
        {
            RobotCommandPurposes.PoiCheck => poiCheck,
            RobotCommandPurposes.RouteTest => routeTest,
            _ => tour
        }
    };
}
