namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>ADR-0102: what deleting a POI removed: its revisions and its robot check runs.</summary>
public sealed record PoiDeletionCounts(int Revisions, int CheckRuns);
