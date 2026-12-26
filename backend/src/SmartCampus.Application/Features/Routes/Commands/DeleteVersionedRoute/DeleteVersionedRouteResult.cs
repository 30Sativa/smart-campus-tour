namespace SmartCampus.Application.Features.Routes.Commands.DeleteVersionedRoute;

public sealed record DeleteVersionedRouteResult(Guid RouteId, string Name, int DeletedRevisions, int DeletedTestRuns, int DeletedRobotTestRuns);
