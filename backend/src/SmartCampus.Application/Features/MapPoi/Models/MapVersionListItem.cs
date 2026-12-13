using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

// No `= default` on a struct parameter of a response record: the OpenAPI document generator answers 500 for it.
public sealed record LatestPassedDeploymentView(string RobotCode, DateTimeOffset RecordedAt, string PackageSha256, Guid RobotId);

/// <summary>An active physical robot whose AssignedMapVersionId is this version ("Đã gán · amr_05").</summary>
public sealed record AssignedRobotView(Guid RobotId, string RobotCode);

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
