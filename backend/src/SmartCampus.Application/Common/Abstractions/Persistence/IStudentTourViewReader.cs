using SmartCampus.Application.Common.Abstractions.Assistant;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Read-only Tour data for an invited Student (docs/architecture.md §3.2.3): the active route and its progress
/// columns. Never roster, account or invitation data.
/// </summary>
public interface IStudentTourViewReader
{
    /// <summary>The Tour's state, progress columns and active route stops in stop order. Null when the Tour does not exist.</summary>
    Task<StudentTourViewData?> LoadAsync(Guid tourId, CancellationToken ct);

    /// <summary>
    /// The POI of the current stop while a RUNNING Tour is at it (CurrentStep PREPARING_VIEW or OBSERVING), for the
    /// Q&amp;A snapshot (§7.1). Null in every other step, including while navigating towards the stop.
    /// </summary>
    Task<AssistantPoi?> FindCurrentPoiAsync(Guid tourId, CancellationToken ct);

    /// <summary>ADR-0081: the text of a narration revision that is APPROVED or SUPERSEDED; null for a draft or none.</summary>
    Task<string?> FindApprovedNarrationTextAsync(Guid narrationRevisionId, CancellationToken ct);
}

/// <param name="NarrationRevisionId">ADR-0081: the approved narration revision a versioned route stop snapshotted; null on a legacy route.</param>
public sealed record StudentTourStopData(int Order, Guid PoiId, string Name, string? Description, string? NarrationText,
    string? AudioUrl, int? NarrationSeconds, int DwellSeconds, Guid? NarrationRevisionId = null);

/// <param name="VideoEvent">ADR-0075: the Tour's newest video switch event type and time; null while it never switched.</param>
/// <param name="ArrivedAt">When the robot reached the stop of the current visit; null when none is recorded.</param>
public sealed record StudentTourViewData(string State, string? CurrentStep, string? OperationalStatus, bool IsHeld,
    Guid? CurrentPoiId, Guid? LastArrivedPoiId, IReadOnlyList<StudentTourStopData> Stops,
    string? VideoEvent = null, DateTimeOffset? VideoEventAt = null, DateTimeOffset? ArrivedAt = null);
