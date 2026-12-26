using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteRobotRunFailureView(Guid RunId, DateTimeOffset? FinishedAt, string RobotCode, string? RobotDisplayName,
    IReadOnlyList<RouteRobotTestFailedStopView> FailedPoints);
