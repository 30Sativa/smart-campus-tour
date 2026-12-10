namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// A Tour event the report reads for stop metrics, Q&amp;A counts and the Tour timeline.
/// Never carries viewer identity or question text (BR-42).
/// </summary>
public sealed record EngagementEventData(string Type, DateTimeOffset At, Guid? StopVisitId, Guid? StopId, int? StopOrder,
    string? Phase, string? RowType, bool OutOfScope, string? ReasonCode = null, string? ReasonNote = null,
    Guid? WinnerStopId = null, int? WinnerVotes = null, string? CommandOutcome = null);
