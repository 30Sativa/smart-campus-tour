using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Tours.Models;

/// <summary><see cref="ReadyBlockers"/> lists every READY condition the Tour fails now; empty when it can be marked READY.</summary>
public sealed record TourPermissions(bool CanEditMetadata, bool CanChangeScheduleAndRoute, bool CanCancel, bool CanDelete = false,
    bool CanMarkReady = false, bool CanReopen = false, IReadOnlyList<ConflictBlocker>? ReadyBlockers = null,
    bool CanChangeCapacity = false, bool CanChangeOperator = false, int MaxCapacity = 0,
    // ADR-0067: before Start a versioned Tour may take the newest approved narration of its POIs.
    bool CanRefreshNarration = false);
