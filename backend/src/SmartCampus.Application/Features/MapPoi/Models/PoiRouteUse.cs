namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>ADR-0102: a route that stops at a POI, named by its newest revision.</summary>
public sealed record PoiRouteUse(Guid ProposalId, Guid RouteId, string RouteName);
