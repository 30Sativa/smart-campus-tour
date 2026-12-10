using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Routes;

/// <summary>What a deactivation would leave running on this route, so Staff can see it before confirming.</summary>
public sealed record ListRouteScheduledToursQuery(Guid RouteId) : IQuery<IReadOnlyList<RouteScheduledTourView>>;
