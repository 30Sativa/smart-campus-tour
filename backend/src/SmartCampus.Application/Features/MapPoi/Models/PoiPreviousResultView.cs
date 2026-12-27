namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>When the older FAIL that still stands for a revision's fingerprint was recorded, and why.</summary>
public sealed record PoiPreviousResultView(DateTimeOffset RecordedAt, string? Reason);
