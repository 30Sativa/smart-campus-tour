namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>Narration: the POI's first narration draft, saved with it (ADR-0079); required.</summary>
public sealed record CreatePoiProposalRequest(Guid RequestId, PoiProposalDraft Draft, PoiNarrationDraft? Narration = null);
