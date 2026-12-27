namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>One narration version of a POI (ADR-0060). State: DRAFT, APPROVED, SUPERSEDED or DISCARDED.</summary>
public sealed record PoiNarrationRevisionView(
    Guid Id, Guid ProposalId, int RevisionNumber, string State, string NarrationText, string? FallbackVideoUrl,
    Guid CreatedByUserId, string CreatedByName, DateTimeOffset CreatedAt,
    Guid LastEditedByUserId, string LastEditedByName, DateTimeOffset LastEditedAt,
    Guid? ApprovedByUserId, string? ApprovedByName, DateTimeOffset? ApprovedAt, string RowVersion);
