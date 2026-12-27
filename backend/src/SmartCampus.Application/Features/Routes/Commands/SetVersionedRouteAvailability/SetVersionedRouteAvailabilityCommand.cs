using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.SetVersionedRouteAvailability;

public sealed record SetVersionedRouteAvailabilityCommand(Guid ActorUserId, Guid RouteId, bool IsActive, RouteAvailabilityRequest Request)
    : IRouteMutationCommand<RouteAvailabilityResult>, IRouteQueueCommand;
