namespace SmartCampus.Application.Features.TourEngagement.Models;

public sealed record TourEngagementView(Guid TourId, string Name, string State, DateTimeOffset ScheduledStartAt,
    DateTimeOffset? StartedAt, DateTimeOffset? EndedAt, string? RouteName, IReadOnlyList<AudienceSegmentView> Audience,
    QuestionTotalsView Questions, int ViewersLeftDuringTour, IReadOnlyList<StopEngagementView> Stops,
    Guid? RouteId = null, Guid? RouteRevisionId = null, string OutcomeKind = "", string? EndReason = null,
    bool ViewerChoosesNextStop = false, int? PlannedDurationSeconds = null, int? ActualDurationSeconds = null,
    int VisitedStops = 0, int SkippedStops = 0, int NotReachedStops = 0, double? RouteCompletionRate = null,
    double? JoinRate = null, double? VotingParticipationRate = null, int BallotsOpened = 0,
    IReadOnlyList<TourTimelineEventView>? Timeline = null);
