namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

public sealed record RouteRobotTestLegView(
    int LegIndex,
    string FromNode,
    string ToNode,
    string FromName,
    string ToName,
    bool IsApproach,
    string Status,
    double? DistanceErrorM,
    string? FailureCode,
    DateTimeOffset? StartedAt,
    DateTimeOffset? FinishedAt);
