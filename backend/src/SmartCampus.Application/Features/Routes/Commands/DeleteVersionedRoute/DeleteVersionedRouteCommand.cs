using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Routes.Commands.DeleteVersionedRoute;

/// <summary>
/// ADR-0102: deletes a versioned route for good while no Tour, in any state, uses it or one of its revisions; a route that
/// passed its test run is deleted the same way. Its revisions, stops, submissions, returns, manual test records, robot test
/// runs with their legs and leg evidence go with it. Otherwise 409 ROUTE_HAS_TOURS: the route can only be retired.
/// </summary>
public sealed record DeleteVersionedRouteCommand(Guid ActorUserId, Guid RouteId)
    : IRouteMutationCommand<DeleteVersionedRouteResult>, IRouteQueueCommand;
