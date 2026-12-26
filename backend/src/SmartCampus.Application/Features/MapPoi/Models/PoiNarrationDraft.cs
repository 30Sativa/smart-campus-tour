namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>The narration written in the POI create form (ADR-0079). FallbackVideoUrl is accepted and ignored, as on
/// <see cref="SavePoiNarrationDraftRequest"/>.</summary>
public sealed record PoiNarrationDraft(string NarrationText, string? FallbackVideoUrl = null);
