namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

public sealed record RouteRobotTestRunView(
    Guid Id,
    Guid RouteRevisionId,
    Guid MapVersionId,
    Guid RobotId,
    string RobotCode,
    string? RobotDisplayName,
    Guid StartedByUserId,
    string? StartedByName,
    DateTimeOffset StartedAt,
    string Status,
    int CurrentLegIndex,
    int LegCount,
    string? FailureCode,
    string? FailureMessage,
    string? AbortReason,
    DateTimeOffset? FinishedAt,
    Guid? PassedRouteTestRunId,
    IReadOnlyList<RouteRobotTestLegView> Legs,
    IReadOnlyList<RouteRobotTestFailedStopView> FailedStops);
