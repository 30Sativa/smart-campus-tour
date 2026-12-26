namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>Creates the POI narration draft when there is none (ExpectedRowVersion absent) or edits it (ADR-0060).</summary>
public sealed record SavePoiNarrationDraftRequest(
    Guid RequestId, string? ExpectedRowVersion, string NarrationText, string? FallbackVideoUrl);
