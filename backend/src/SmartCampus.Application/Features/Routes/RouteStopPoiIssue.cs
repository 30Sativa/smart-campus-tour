using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>One stop whose POI is not usable as the route pins it.</summary>
public sealed record RouteStopPoiIssue(RouteRevisionStop Stop, string Code);
