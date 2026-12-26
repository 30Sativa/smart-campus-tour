using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>
/// ROUTE_TEST commands (ADR-0090, ADR-0098). They have the exact shape of the POI_CHECK GoTo and its Cancel by
/// targetCommandId (no Tour, no LegId), so they reuse those factories and only carry their own purpose.
/// </summary>
public static class RouteTestRobotCommands
{
    public static RobotCommand GoTo(Guid robotId, string mapKey, string frameId, decimal x, decimal y, decimal yaw,
        DateTimeOffset issuedAt, DateTimeOffset acceptBy, Guid? issuedByUserId)
    {
        var command = RobotCommand.PoiCheckGoTo(robotId, mapKey, frameId, x, y, yaw, issuedAt, acceptBy, issuedByUserId);
        command.Purpose = RobotCommandPurposes.RouteTest;
        return command;
    }

    /// <summary>Stops <paramref name="goTo"/>; the bridge finds the Nav2 goal by targetCommandId.</summary>
    public static RobotCommand CancelOf(RobotCommand goTo, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = RobotCommand.CancelOfPoiCheck(goTo, issuedAt, issuedByUserId);
        command.Purpose = RobotCommandPurposes.RouteTest;
        return command;
    }
}
