using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.ReturnRouteRevision;

/// <summary>
/// ADR-0102: Technical Staff return the current submitted revision of a route to Staff with a reason, while it still waits
/// for its test run: not PASS and no robot test run open on it. The revision reads RETURNED from then on.
/// </summary>
public sealed record ReturnRouteRevisionCommand(Guid ActorUserId, Guid RevisionId, ReturnRouteRevisionRequest Request)
    : IRouteMutationCommand<RouteRevisionView>, IRouteQueueCommand;
