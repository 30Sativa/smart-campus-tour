namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>
/// ADR-0098: tells the Technical consoles that a route test run was created or changed state (<c>RouteTestRunUpdated</c> on
/// <c>/hubs/technical</c>, args runId, routeRevisionId, status). A hint like <c>PoiCheckRunUpdated</c>: the run API stays the
/// source of truth. Api implements it; without it nothing is told.
/// </summary>
public interface IRouteTestRunNotifier
{
    void RouteTestRunUpdated(Guid runId, Guid routeRevisionId, string status);
}
