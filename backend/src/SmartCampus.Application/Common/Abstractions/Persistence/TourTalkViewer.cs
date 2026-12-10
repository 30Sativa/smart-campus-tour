namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// The invited row behind a Student session, for Tour talk (ADR-0070): an open, unexpired session of an unrevoked,
/// unexpired invitation on an active ACCEPTED row of this Tour, the same rules as Q&amp;A.
/// </summary>
public sealed record TourTalkViewer(Guid RosterRowId, string DisplayName, string? ClassName, string RowType, string TourState,
    DateTimeOffset ScheduledStartAt);
