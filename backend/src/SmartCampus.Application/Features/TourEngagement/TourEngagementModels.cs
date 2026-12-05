namespace SmartCampus.Application.Features.TourEngagement;

/// <summary>Tour event types the engagement report reads or writes (ADR-0071).</summary>
public static class TourEngagementEvents
{
    /// <summary>One answered Student question. DataJson: <c>{"phase","rowType","outOfScope"}</c>; never question text.</summary>
    public const string QuestionAsked = "STUDENT_QUESTION_ASKED";

    public const string PhaseWaitingRoom = "WAITING_ROOM";
    public const string PhaseTour = "TOUR";
}

/// <summary>What the report can say about a stop, translated by the web.</summary>
public static class EngagementSignals
{
    /// <summary>The stop with the most questions (at least two).</summary>
    public const string MostQuestions = "MOST_QUESTIONS";
    /// <summary>The stop where most viewers left (at least two, and at least a fifth of those who joined).</summary>
    public const string MostLeft = "MOST_LEFT";
    /// <summary>The stop viewers voted for most (at least two votes).</summary>
    public const string MostVoted = "MOST_VOTED";
    /// <summary>The robot stayed at least half again its planned dwell and a minute longer.</summary>
    public const string OverDwell = "OVER_DWELL";
    /// <summary>The robot left before half of its planned dwell.</summary>
    public const string ShortDwell = "SHORT_DWELL";
    /// <summary>The Operator skipped the stop (in the overview: in at least half of its Tours).</summary>
    public const string Skipped = "SKIPPED";
    /// <summary>Visited at least twice in the period and never asked about.</summary>
    public const string NoQuestions = "NO_QUESTIONS";
}

public static class EngagementStopOutcomes
{
    public const string Visited = "VISITED";
    public const string Skipped = "SKIPPED";
    public const string NotReached = "NOT_REACHED";
}

/// <summary>Business outcome classification derived from Tour state and timestamps (no new Tour state added).</summary>
public static class EngagementTourOutcomes
{
    public const string Completed = "COMPLETED";
    public const string EndedEarly = "ENDED_EARLY";
    public const string CancelledBeforeStart = "CANCELLED_BEFORE_START";
    public const string Running = "RUNNING";
    public const string Upcoming = "UPCOMING";
}

public static class TimelineCategories
{
    public const string Lifecycle = "LIFECYCLE";
    public const string Stop = "STOP";
    public const string Voting = "VOTING";
    public const string Incident = "INCIDENT";
    public const string Recovery = "RECOVERY";
}

/// <summary>
/// Participation of one invitation type: <see cref="AcceptedRows"/> invited, <see cref="JoinedRows"/> opened the Tour at least
/// once, <see cref="VotedRows"/> voted at least once, <see cref="Questions"/> questions from that type.
/// A SHARED_VIEWING row represents one shared projector room, never a count of individual students.
/// </summary>
public sealed record AudienceSegmentView(string RowType, int AcceptedRows, int JoinedRows, int VotedRows, int Questions);

public sealed record QuestionTotalsView(int Total, int WaitingRoom, int DuringTour, int AtStops, int OutOfScope);

/// <summary>
/// One persisted operational event on the Tour timeline. Built solely from real recorded TourEvents / TourStopVisits
/// without any fabricated events, viewer identity or question text (BR-42).
/// </summary>
public sealed record TourTimelineEventView(string Type, string Category, DateTimeOffset At, string? StopName = null,
    string? ReasonCode = null, string? Note = null, int? Votes = null);

/// <summary>
/// One stop of the Tour in planned order. <see cref="VisitOrder"/> is the order it was reached; <see cref="ActualDwellSeconds"/>
/// runs from arrival to departure. <see cref="BallotVoters"/> voted in the ballot held at this stop, <see cref="VotesReceived"/>
/// chose this stop in any ballot, and <see cref="ViewersLeft"/> left the Tour while the robot was here.
/// </summary>
public sealed record StopEngagementView(Guid StopId, Guid PoiId, string Name, int PlannedOrder, int? VisitOrder, string Outcome,
    DateTimeOffset? ArrivedAt, int? ActualDwellSeconds, int PlannedDwellSeconds, int Questions, int BallotVoters, int VotesReceived,
    int ViewersLeft, IReadOnlyList<string> Signals, int? DwellDifferenceSeconds = null, bool BallotOpened = false,
    bool EligibleAsVoteCandidate = false);

public sealed record TourEngagementView(Guid TourId, string Name, string State, DateTimeOffset ScheduledStartAt,
    DateTimeOffset? StartedAt, DateTimeOffset? EndedAt, string? RouteName, IReadOnlyList<AudienceSegmentView> Audience,
    QuestionTotalsView Questions, int ViewersLeftDuringTour, IReadOnlyList<StopEngagementView> Stops,
    Guid? RouteId = null, Guid? RouteRevisionId = null, string OutcomeKind = "", string? EndReason = null,
    bool ViewerChoosesNextStop = false, int? PlannedDurationSeconds = null, int? ActualDurationSeconds = null,
    int VisitedStops = 0, int SkippedStops = 0, int NotReachedStops = 0, double? RouteCompletionRate = null,
    double? JoinRate = null, double? VotingParticipationRate = null, int BallotsOpened = 0,
    IReadOnlyList<TourTimelineEventView>? Timeline = null);

/// <summary>
/// One POI over every ended Tour of the period; averages and <see cref="QuestionsPerVisit"/> are null when nothing was visited/measured.
/// </summary>
public sealed record PoiEngagementView(Guid PoiId, string Name, int Tours, int Visits, int Skips, int Questions,
    double? QuestionsPerVisit, int? AverageDwellSeconds, int? AveragePlannedDwellSeconds, int VotesReceived, int ViewersLeft,
    IReadOnlyList<string> Signals, int NotReached = 0, double? SkipRate = null, int? AverageDwellDifferenceSeconds = null,
    int VoteEligibleTours = 0, int JoinedInVisitedTours = 0, double? DropOffRate = null, Guid? LatestRouteId = null,
    int RouteCount = 0);

public sealed record EngagementTourRowView(Guid TourId, string Name, string State, DateTimeOffset? StartedAt, string? RouteName,
    int AcceptedRows, int JoinedRows, int Questions, int ViewersLeft, string OutcomeKind = "", int? ActualDurationSeconds = null,
    int VisitedStops = 0, int TotalStops = 0, int VotedRows = 0, bool ViewerChoosesNextStop = false);

/// <summary>One chronological point in Period Analytics trend charts, built strictly from persisted ended Tours.</summary>
public sealed record EngagementTrendPointView(DateTimeOffset BucketStart, string Label, int TourCount, int CompletedCount,
    int EndedEarlyCount, int AcceptedRows, int JoinedRows, double? JoinRate, int Questions, double? QuestionsPerTour,
    int ViewersLeft);

public sealed record EngagementRouteOptionView(Guid RouteId, string Name);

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
