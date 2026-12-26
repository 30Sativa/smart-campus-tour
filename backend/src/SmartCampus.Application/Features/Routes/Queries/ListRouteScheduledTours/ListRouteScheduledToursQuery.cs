using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteScheduledTours;

/// <summary>What a deactivation would leave running on this route, so Staff can see it before confirming.</summary>
public sealed record ListRouteScheduledToursQuery(Guid RouteId) : IQuery<IReadOnlyList<RouteScheduledTourView>>;
