namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

public sealed record RouteRevisionRobotTestRunsView(
    Guid RouteRevisionId,
    bool CanStart,
    string? BlockerCode,
    string? BlockerMessage,
    IReadOnlyList<RouteUnverifiedPoiView> UnverifiedPois,
    Guid? ReadyRobotId,
    string? ReadyRobotCode,
    string? ReadyRobotDisplayName,
    string? MapAreaName,
    int? MapVersionNumber,
    IReadOnlyList<RouteRobotTestRunView> Runs);
