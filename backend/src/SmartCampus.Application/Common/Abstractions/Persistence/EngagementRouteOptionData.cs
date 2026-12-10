namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>A distinct route that had ended or cancelled Tours in a period, for Period Analytics filtering.</summary>
public sealed record EngagementRouteOptionData(Guid RouteId, string Name);
