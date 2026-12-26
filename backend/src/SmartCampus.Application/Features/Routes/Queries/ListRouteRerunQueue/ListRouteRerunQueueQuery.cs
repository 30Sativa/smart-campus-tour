using MediatR;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteRerunQueue;

/// <summary>Current revisions whose effective PASS was measured before dwell was included, so they cannot be scheduled (ADR-0048).</summary>
public sealed record ListRouteRerunQueueQuery() : IRequest<IReadOnlyList<RouteRevisionView>>;
