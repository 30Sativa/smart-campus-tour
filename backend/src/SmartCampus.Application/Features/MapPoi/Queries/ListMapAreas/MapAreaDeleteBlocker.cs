namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;

/// <summary>One kind of row that refers to a map area (code as in AREA_HAS_DATA: MAP_ASSIGNMENT, POI, ROUTE, ...).</summary>
public sealed record MapAreaDeleteBlocker(string Code, int Count);
