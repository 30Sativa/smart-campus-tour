using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapVersionListItem(MapVersionView Map, MapDeploymentCheckView? LatestDeployment,
    string TechnicalCheckStatus, bool CanUseForPoiPreparation, string? PreparationBlockReasonCode,
    string? PreparationBlockReason, MapDeploymentCheckView? PreparationEvidence,
    IReadOnlyList<CurrentlyDeployedRobot> CurrentlyDeployedOn, decimal PoiClearanceMeters,
    int RouteMinStops, decimal RouteMinStopSeparationMeters, RunningRobotView? RunningRobot,
    // ADR-0076: Routes:NarrationCharsPerSecond, the pace the READY check estimates narration with.
    decimal RouteNarrationCharsPerSecond = Routes.RouteRuleSettings.DefaultNarrationCharsPerSecond,
    LatestPassedDeploymentView? LatestPassedDeployment = null,
    IReadOnlyList<AssignedRobotView>? AssignedRobots = null,
    // ADR-0100: the active uploaded 3D model and its fit, or null.
    MapVersionModelView? Model = null)
{
    public static IReadOnlyList<AssignedRobotView> AssignedTo(Guid mapVersionId, IEnumerable<Robot> assignedRobots) =>
        assignedRobots.Where(robot => robot.AssignedMapVersionId == mapVersionId).OrderBy(robot => robot.RobotCode, StringComparer.Ordinal)
            .Select(robot => new AssignedRobotView(robot.Id, robot.RobotCode)).ToArray();
}
