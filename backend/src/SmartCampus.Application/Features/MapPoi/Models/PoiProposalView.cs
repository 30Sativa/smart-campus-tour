using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// CanDiscard: no revision of this proposal ever passed verification (ADR-0051). Narration: the current approved and
/// draft narration versions (ADR-0060); every reader fills it.
/// </summary>
public sealed record PoiProposalView(Guid Id, int CurrentRevision, string RowVersion, DateTimeOffset CreatedAt,
    DateTimeOffset? UpdatedAt, PoiRevisionView Revision, string? SourcePoiId = null,
    bool CanDiscard = false, DateTimeOffset? DiscardedAt = null, PoiNarrationSummary? Narration = null,
    bool CanRetire = false, DateTimeOffset? RetiredAt = null, bool CanReactivate = false,
    // ADR-0062: who retired the POI, while it is retired.
    ActorStamp? RetiredBy = null,
    // ADR-0102: deleted for good only while no route (retired ones included) stops at it; otherwise the routes, and it can
    // only be retired.
    bool CanDelete = false,
    IReadOnlyList<string>? DeleteBlockedBy = null);
