namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>A TourStopVisits row of a voting Tour (ADR-0065); older Tours have these but no STOP_ARRIVED event.</summary>
public sealed record EngagementVisitData(Guid StopVisitId, Guid StopId, DateTimeOffset At, string Outcome,
    DateTimeOffset? BallotClosesAt = null, DateTimeOffset? BallotClosedAt = null, Guid? ChosenStopId = null,
    string? ChosenReason = null, int? ChosenVoteCount = null);
