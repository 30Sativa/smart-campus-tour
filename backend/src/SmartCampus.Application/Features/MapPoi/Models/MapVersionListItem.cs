using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record LatestPassedDeploymentView(string RobotCode, DateTimeOffset RecordedAt, string PackageSha256);

public sealed record MapVersionListItem(MapVersionView Map, MapDeploymentCheckView? LatestDeployment,
    string TechnicalCheckStatus, bool CanUseForPoiPreparation, string? PreparationBlockReasonCode,
    string? PreparationBlockReason, MapDeploymentCheckView? PreparationEvidence,
    IReadOnlyList<CurrentlyDeployedRobot> CurrentlyDeployedOn, decimal PoiClearanceMeters,
    int RouteMinStops, decimal RouteMinStopSeparationMeters, RunningRobotView? RunningRobot,
    // ADR-0076: Routes:NarrationCharsPerSecond, the pace the READY check estimates narration with.
    decimal RouteNarrationCharsPerSecond = Routes.RouteRuleSettings.DefaultNarrationCharsPerSecond,
    LatestPassedDeploymentView? LatestPassedDeployment = null);
