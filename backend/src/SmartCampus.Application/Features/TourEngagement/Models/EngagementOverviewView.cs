namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>
/// The period report. <see cref="TourCount"/> is executed &amp; ended Tours (Completed + EndedEarly);
/// <see cref="CancelledBeforeStartTourCount"/> counts scheduled Tours in the window cancelled before starting.
/// <see cref="JoinRate"/> is joined rows / accepted rows over executed Tours; <see cref="Truncated"/> says the
/// period held more ended Tours than were read.
/// </summary>
public sealed record EngagementOverviewView(DateTimeOffset From, DateTimeOffset To, int TourCount, double? JoinRate,
    double? QuestionsPerTour, IReadOnlyList<AudienceSegmentView> Audience, QuestionTotalsView Questions,
    IReadOnlyList<PoiEngagementView> Pois, IReadOnlyList<EngagementTourRowView> Tours, bool Truncated,
    int CompletedTourCount = 0, int EndedEarlyTourCount = 0, int CancelledBeforeStartTourCount = 0,
    int TotalScheduledTourCount = 0, double? CompletionRate = null, double? ExecutedCompletionRate = null,
    int VotingTourCount = 0, double? VotingParticipationRate = null, int? AverageDwellSeconds = null,
    int? AveragePlannedDwellSeconds = null, IReadOnlyList<EngagementTrendPointView>? Trends = null,
    IReadOnlyList<EngagementRouteOptionView>? Routes = null);
