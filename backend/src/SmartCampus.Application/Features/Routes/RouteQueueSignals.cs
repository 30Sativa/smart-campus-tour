namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// A route command whose success changes what the Technical Staff route-test pages and bell show: Staff saving or
/// submitting a route revision, stopping or reopening a route, and a Technical Staff test run. After it commits, the
/// Technical consoles are told to re-read (<c>RouteQueueUpdated</c> on <c>/hubs/technical</c>).
/// <c>RouteQueueSignalTests</c> holds the list.
/// </summary>
public interface IRouteQueueCommand
{
}

/// <summary>
/// Told after a <see cref="IRouteQueueCommand"/> has committed. A hint only, like <c>PoiQueueUpdated</c>: no payload,
/// may be coalesced or lost, and the route API stays the source of truth.
/// </summary>
public interface IRouteQueueNotifier
{
    void RouteQueueChanged();
}

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told.</summary>
public sealed class NoRouteQueueNotifier : IRouteQueueNotifier
{
    public void RouteQueueChanged() { }
}
