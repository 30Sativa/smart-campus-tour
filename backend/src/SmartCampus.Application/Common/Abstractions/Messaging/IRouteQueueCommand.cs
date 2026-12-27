namespace SmartCampus.Application.Common.Abstractions.Messaging;

/// <summary>
/// A route command whose success changes what the Technical Staff route-test pages and bell show: Staff saving or
/// submitting a route revision, stopping or reopening a route, and a Technical Staff test run. After it commits, the
/// Technical consoles are told to re-read (<c>RouteQueueUpdated</c> on <c>/hubs/technical</c>).
/// <c>RouteQueueSignalTests</c> holds the list.
/// </summary>
public interface IRouteQueueCommand
{
}
