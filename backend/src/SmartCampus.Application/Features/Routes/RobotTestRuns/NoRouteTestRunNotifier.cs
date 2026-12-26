namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told.</summary>
public sealed class NoRouteTestRunNotifier : IRouteTestRunNotifier
{
    public void RouteTestRunUpdated(Guid runId, Guid routeRevisionId, string status) { }
}
