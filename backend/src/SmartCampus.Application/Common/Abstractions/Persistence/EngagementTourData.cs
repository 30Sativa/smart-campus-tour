namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Raw facts of one Tour for the Staff engagement report (ADR-0071), read without locks. Nothing here names a person:
/// roster rows appear only as an id with their row type, sessions only as times and row ids, and questions only as counted events.
/// </summary>
public sealed record EngagementTourData(Guid Id, string Name, string State, DateTimeOffset ScheduledStartAt,
    DateTimeOffset? StartedAt, DateTimeOffset? EndedAt, string? RouteName,
    IReadOnlyList<EngagementStopData> Stops, IReadOnlyList<EngagementRowData> Rows, IReadOnlyList<EngagementEventData> Events,
    IReadOnlyList<EngagementVisitData> Visits, IReadOnlyList<EngagementVoteData> Votes, IReadOnlyList<EngagementSessionData> Sessions,
    Guid? RouteId = null, Guid? RouteRevisionId = null, string? EndReason = null, bool ViewerChoosesNextStop = false,
    int? PlannedDurationSeconds = null);
