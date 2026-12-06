using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.TourEngagement;

/// <summary>
/// Turns the raw facts of <see cref="ITourEngagementReader"/> into the Staff engagement report (ADR-0071). Pure: the same
/// data and time give the same report, so the unit tests cover every rule here.
/// </summary>
public static class TourEngagementCalculator
{
    /// <summary>A viewer who comes back within the reconnect window has not left; the same window ends a heartbeat.</summary>
    public static readonly TimeSpan ReconnectWindow = TimeSpan.FromMinutes(2);

    private static readonly TimeSpan CampusOffset = TimeSpan.FromHours(7);

    public static readonly IReadOnlyList<string> RowTypes = ["INDIVIDUAL", "SHARED_VIEWING"];

    private sealed record Visit(Guid Id, Guid StopId, DateTimeOffset ArrivedAt, DateTimeOffset? LeftAt, bool Measured);

    public static string ClassifyOutcome(string state, DateTimeOffset? startedAt) => state switch
    {
        "COMPLETED" or "ENDED" => EngagementTourOutcomes.Completed,
        "CANCELLED" when startedAt is not null => EngagementTourOutcomes.EndedEarly,
        "CANCELLED" => EngagementTourOutcomes.CancelledBeforeStart,
        "RUNNING" => EngagementTourOutcomes.Running,
        _ => EngagementTourOutcomes.Upcoming,
    };

    public static TourEngagementView Build(EngagementTourData tour, DateTimeOffset now)
    {
        var visits = Visits(tour);
        var skipped = Skipped(tour);
        var questions = tour.Events.Where(e => e.Type == TourEngagementEvents.QuestionAsked).ToList();
        var left = LeftAt(tour, now);
        var visitOfLeave = left.Select(at => visits.FirstOrDefault(v => at >= v.ArrivedAt && (v.LeftAt is null || at < v.LeftAt))?.Id)
            .Where(id => id is not null).Select(id => id!.Value).ToList();

        var countedRowIds = tour.Rows.Where(r => !r.RevokedDuringTour).Select(r => r.RowId).ToHashSet();
        // Deduplicate defensively per (StopVisitId, RowId) so a vote change never double-counts, and count only active unrevoked ACCEPTED rows.
        var countedVotes = tour.Votes
            .GroupBy(v => (v.StopVisitId, v.RowId))
            .Select(g => g.Last())
            .Where(v => v.ChosenStopId is not null && countedRowIds.Contains(v.RowId))
            .ToList();

        var isVotingTour = tour.ViewerChoosesNextStop || countedVotes.Count > 0 || tour.Visits.Any(v => v.BallotClosesAt is not null);
        var visitById = tour.Visits.GroupBy(v => v.StopVisitId).ToDictionary(g => g.Key, g => g.First());

        var accepted = tour.Rows.Count;
        var joined = tour.Rows.Count(row => row.Joined);
        var votedRows = tour.Rows.Count(row => countedVotes.Any(v => v.RowId == row.RowId));

        // Determine which visited stops actually opened a ballot BEFORE marking stops vote-eligible:
        // a voting-route Tour that ended before opening any ballot gave Viewers zero opportunity to vote.
        var ballotOpenedVisitIds = visits
            .Where(v => (visitById.TryGetValue(v.Id, out var vr) && vr.BallotClosesAt is not null)
                || countedVotes.Any(vote => vote.StopVisitId == v.Id))
            .Select(v => v.Id)
            .ToHashSet();
        var ballotsOpened = ballotOpenedVisitIds.Count;

        var stops = tour.Stops.OrderBy(stop => stop.StopOrder).Select(stop =>
        {
            var visit = visits.FirstOrDefault(v => v.StopId == stop.StopId);
            var visitIndex = visit is null ? -1 : visits.IndexOf(visit);
            int? dwell = visit is { Measured: true, LeftAt: { } leftAt } ? Math.Max(0, (int)Math.Round((leftAt - visit.ArrivedAt).TotalSeconds)) : null;
            int? dwellDiff = dwell is { } d ? d - stop.PlannedDwellSeconds : null;
            var ballotVoters = visit is null ? 0 : countedVotes.Where(v => v.StopVisitId == visit.Id).Select(v => v.RowId).Distinct().Count();
            var ballotOpened = visit is not null && ballotOpenedVisitIds.Contains(visit.Id);
            var eligibleAsVoteCandidate = isVotingTour && ballotsOpened > 0 && stop.StopOrder > 1;
            return new StopEngagementView(stop.StopId, stop.PoiId, stop.Name, stop.StopOrder,
                visitIndex < 0 ? null : visitIndex + 1,
                visit is not null ? EngagementStopOutcomes.Visited : skipped.Contains(stop.StopId) ? EngagementStopOutcomes.Skipped
                    : EngagementStopOutcomes.NotReached,
                visit?.ArrivedAt, dwell, stop.PlannedDwellSeconds,
                visit is null ? 0 : questions.Count(q => q.StopVisitId == visit.Id),
                ballotVoters,
                countedVotes.Count(v => v.ChosenStopId == stop.StopId),
                visit is null ? 0 : visitOfLeave.Count(id => id == visit.Id), [],
                dwellDiff, ballotOpened, eligibleAsVoteCandidate);
        }).ToList();

        stops = WithSignals(stops, joined);

        var visitedStops = stops.Count(s => s.Outcome == EngagementStopOutcomes.Visited);
        var skippedStops = stops.Count(s => s.Outcome == EngagementStopOutcomes.Skipped);
        var notReachedStops = stops.Count(s => s.Outcome == EngagementStopOutcomes.NotReached);
        int? actualDuration = tour.StartedAt is { } started && tour.EndedAt is { } ended && ended >= started
            ? (int)Math.Round((ended - started).TotalSeconds) : null;
        double? routeCompletionRate = stops.Count == 0 ? null : Math.Round((double)visitedStops / stops.Count, 3);
        double? joinRate = accepted == 0 ? null : Math.Round((double)joined / accepted, 3);
        double? votingParticipationRate = ballotsOpened == 0 || joined == 0 ? null : Math.Round((double)votedRows / joined, 3);
        var outcomeKind = ClassifyOutcome(tour.State, tour.StartedAt);
        var timeline = BuildTimeline(tour, stops);

        return new TourEngagementView(tour.Id, tour.Name, tour.State, tour.ScheduledStartAt, tour.StartedAt, tour.EndedAt, tour.RouteName,
            Audience([tour], countedVotes), Totals(questions), left.Count, stops,
            tour.RouteId, tour.RouteRevisionId, outcomeKind, tour.EndReason, isVotingTour, tour.PlannedDurationSeconds, actualDuration,
            visitedStops, skippedStops, notReachedStops, routeCompletionRate, joinRate, votingParticipationRate, ballotsOpened, timeline);
    }

    public static EngagementOverviewView Overview(IReadOnlyList<EngagementTourData> tours, DateTimeOffset from, DateTimeOffset to,
        bool truncated, DateTimeOffset now, int cancelledBeforeStartCount = 0,
        IReadOnlyList<EngagementRouteOptionData>? periodRoutes = null, bool outcomeFiltered = false)
    {
        var built = tours.Select(tour => (Data: tour, View: Build(tour, now))).ToList();
        var accepted = tours.Sum(tour => tour.Rows.Count);
        var joined = tours.Sum(tour => tour.Rows.Count(row => row.Joined));
        var questions = tours.SelectMany(tour => tour.Events).Where(e => e.Type == TourEngagementEvents.QuestionAsked).ToList();

        var completedCount = built.Count(item => item.View.OutcomeKind == EngagementTourOutcomes.Completed);
        var endedEarlyCount = built.Count(item => item.View.OutcomeKind == EngagementTourOutcomes.EndedEarly);
        var totalScheduledCount = tours.Count + cancelledBeforeStartCount;
        // Completion rate is tautological (100% or 0%) when the caller filtered by outcome, so return null in that case.
        double? completionRate = outcomeFiltered || totalScheduledCount == 0 ? null : Math.Round((double)completedCount / totalScheduledCount, 3);
        double? executedCompletionRate = outcomeFiltered || tours.Count == 0 ? null : Math.Round((double)completedCount / tours.Count, 3);

        // Voting participation counts only Tours where at least one ballot actually opened (never Tours that ended before opening a ballot).
        var votingTours = built.Where(item => item.View.BallotsOpened > 0).ToList();
        var joinedInVotingTours = votingTours.Sum(item => item.View.Audience.Sum(a => a.JoinedRows));
        var votedInVotingTours = votingTours.Sum(item => item.View.Audience.Sum(a => a.VotedRows));
        double? votingParticipationRate = joinedInVotingTours == 0 ? null : Math.Round((double)votedInVotingTours / joinedInVotingTours, 3);

        var allMeasuredStops = built.SelectMany(item => item.View.Stops).Where(stop => stop.ActualDwellSeconds is not null).ToList();
        int? overallAvgDwell = allMeasuredStops.Count == 0 ? null : (int)Math.Round(allMeasuredStops.Average(s => s.ActualDwellSeconds!.Value));
        int? overallAvgPlannedDwell = allMeasuredStops.Count == 0 ? null : (int)Math.Round(allMeasuredStops.Average(s => s.PlannedDwellSeconds));

        var pois = built.SelectMany(item =>
            {
                var joinedInTour = item.View.Audience.Sum(a => a.JoinedRows);
                return item.View.Stops.Select(stop => (item.View.TourId, item.Data.RouteId, JoinedInTour: joinedInTour, Stop: stop));
            })
            .GroupBy(item => item.Stop.PoiId)
            .Select(group =>
            {
                var entries = group.ToList();
                var items = entries.Select(item => item.Stop).ToList();
                var tourCount = entries.Select(item => item.TourId).Distinct().Count();
                var visits = items.Count(stop => stop.Outcome == EngagementStopOutcomes.Visited);
                var skips = items.Count(stop => stop.Outcome == EngagementStopOutcomes.Skipped);
                var notReached = items.Count(stop => stop.Outcome == EngagementStopOutcomes.NotReached);
                var measured = items.Where(stop => stop.ActualDwellSeconds is not null).ToList();
                var asked = items.Sum(stop => stop.Questions);
                int? avgActual = measured.Count == 0 ? null : (int)Math.Round(measured.Average(stop => stop.ActualDwellSeconds!.Value));
                // Match planned dwell to the exact measured visits so OVER_DWELL/SHORT_DWELL compare apples to apples across revisions.
                int? avgPlanned = measured.Count > 0
                    ? (int)Math.Round(measured.Average(stop => stop.PlannedDwellSeconds))
                    : (items.Count == 0 ? null : (int)Math.Round(items.Average(stop => stop.PlannedDwellSeconds)));
                int? avgDiff = avgActual is { } a && avgPlanned is { } p ? a - p : null;
                var joinedInVisitedTours = entries.Where(e => e.Stop.Outcome == EngagementStopOutcomes.Visited).Sum(e => e.JoinedInTour);
                var viewersLeft = items.Sum(stop => stop.ViewersLeft);
                double? dropOffRate = joinedInVisitedTours == 0 ? null : Math.Round((double)viewersLeft / joinedInVisitedTours, 3);
                double? skipRate = tourCount == 0 ? null : Math.Round((double)skips / tourCount, 3);
                var voteEligibleTours = items.Count(stop => stop.EligibleAsVoteCandidate);
                var distinctRoutes = entries.Select(e => e.RouteId).Where(id => id is not null).Select(id => id!.Value).Distinct().ToList();
                var latestRouteId = distinctRoutes.Count > 0 ? distinctRoutes[0] : (Guid?)null;
                return new PoiEngagementView(group.Key,
                    // The name of the newest Tour's revision: the list is newest first.
                    items[0].Name,
                    tourCount, visits, skips, asked,
                    visits == 0 ? null : Math.Round((double)asked / visits, 2),
                    avgActual, avgPlanned,
                    items.Sum(stop => stop.VotesReceived), viewersLeft, [],
                    notReached, skipRate, avgDiff, voteEligibleTours, joinedInVisitedTours, dropOffRate, latestRouteId, distinctRoutes.Count);
            }).ToList();
        pois = WithSignals(pois)
            .OrderByDescending(poi => poi.QuestionsPerVisit ?? -1)
            .ThenByDescending(poi => poi.Visits)
            .ThenBy(poi => poi.Name, StringComparer.Ordinal)
            .ToList();

        var rows = built.Select(item =>
        {
            var view = item.View;
            return new EngagementTourRowView(view.TourId, view.Name, view.State, view.StartedAt, view.RouteName,
                view.Audience.Sum(a => a.AcceptedRows), view.Audience.Sum(a => a.JoinedRows), view.Questions.Total, view.ViewersLeftDuringTour,
                view.OutcomeKind, view.ActualDurationSeconds, view.VisitedStops, view.Stops.Count,
                view.Audience.Sum(a => a.VotedRows), view.ViewerChoosesNextStop);
        }).ToList();

        var audience = AggregateAudience(built.Select(item => item.View.Audience).ToList());
        var trends = BuildTrends(built.Select(item => item.View).ToList(), from, to);
        var routes = (periodRoutes ?? [])
            .Select(r => new EngagementRouteOptionView(r.RouteId, r.Name))
            .OrderBy(r => r.Name, StringComparer.Ordinal)
            .ToList();

        return new EngagementOverviewView(from, to, tours.Count, accepted == 0 ? null : Math.Round((double)joined / accepted, 3),
            tours.Count == 0 ? null : Math.Round((double)questions.Count / tours.Count, 2), audience, Totals(questions), pois, rows,
            truncated, completedCount, endedEarlyCount, cancelledBeforeStartCount, totalScheduledCount, completionRate,
            executedCompletionRate, votingTours.Count, votingParticipationRate, overallAvgDwell, overallAvgPlannedDwell, trends, routes);
    }

    /// <summary>
    /// Reached stops in arrival order. STOP_ARRIVED events come first; a voting Tour recorded before them still has its
    /// TourStopVisits rows. A visit ends at VISIT_CLOSED, else at the next arrival or the end of the Tour.
    /// </summary>
    private static List<Visit> Visits(EngagementTourData tour)
    {
        var arrivals = tour.Events.Where(e => e.Type == TourLifecycleEvents.StopArrived && e.StopVisitId is not null && e.StopId is not null)
            .Select(e => (Id: e.StopVisitId!.Value, StopId: e.StopId!.Value, e.At)).ToList();
        arrivals.AddRange(tour.Visits
            .Where(v => v.Outcome == TourStopVisitOutcomes.Arrived && arrivals.All(a => a.Id != v.StopVisitId))
            .Select(v => (Id: v.StopVisitId, v.StopId, v.At)));
        // One visit per stop: the first arrival counts (ADR-0065 gives each POI one visit).
        arrivals = arrivals.OrderBy(a => a.At).GroupBy(a => a.StopId).Select(g => g.First()).OrderBy(a => a.At).ToList();
        var closes = tour.Events.Where(e => e.Type == TourLifecycleEvents.VisitClosed && e.StopVisitId is not null)
            .GroupBy(e => e.StopVisitId!.Value).ToDictionary(g => g.Key, g => g.Min(e => e.At));
        return arrivals.Select((a, i) =>
        {
            if (closes.TryGetValue(a.Id, out var closed)) return new Visit(a.Id, a.StopId, a.At, closed, true);
            DateTimeOffset? next = i + 1 < arrivals.Count ? arrivals[i + 1].At : tour.EndedAt;
            return new Visit(a.Id, a.StopId, a.At, next, next is not null);
        }).ToList();
    }

    private static HashSet<Guid> Skipped(EngagementTourData tour)
    {
        var byOrder = tour.Stops.ToDictionary(stop => stop.StopOrder, stop => stop.StopId);
        var skipped = tour.Events.Where(e => e.Type == TourLifecycleEvents.StopSkipped && e.StopOrder is not null && byOrder.ContainsKey(e.StopOrder.Value))
            .Select(e => byOrder[e.StopOrder!.Value]).ToHashSet();
        skipped.UnionWith(tour.Visits.Where(v => v.Outcome == TourStopVisitOutcomes.Skipped).Select(v => v.StopId));
        return skipped;
    }

    /// <summary>
    /// Effective end timestamp of one session. A session closed by INVITATION_REVOKED *after* the Tour ended
    /// (for instance by 30-day personal data retention under ADR-0077) was still open when the Tour ended,
    /// so we preserve its LastSeenAt so engagement counts never drift after retention.
    /// </summary>
    private static DateTimeOffset? SessionEffectiveEnd(EngagementSessionData session, DateTimeOffset? tourEndedAt) =>
        session.EndReason switch
        {
            "LOGOUT" => session.EndedAt,
            "INVITATION_REVOKED" when tourEndedAt is { } ended && session.EndedAt is { } revAt && revAt > ended
                => session.LastSeenAt ?? session.CreatedAt,
            "INVITATION_REVOKED" => null,
            _ => session.LastSeenAt ?? session.CreatedAt,
        };

    private static bool WasRevokedDuringTour(EngagementSessionData session, DateTimeOffset? tourEndedAt) =>
        session.EndReason == "INVITATION_REVOKED" &&
        !(tourEndedAt is { } ended && session.EndedAt is { } revAt && revAt > ended);

    /// <summary>
    /// When each viewer row left the running Tour. Grouping by RosterRowId ensures:
    /// (1) another viewer joining within 2 minutes never suppresses this viewer's departure,
    /// (2) a viewer who drops and reconnects (even after 2 minutes) and stays to the end is not counted as leaving,
    /// (3) a viewer who disconnects twice is counted at most once (at their final departure).
    /// </summary>
    private static List<DateTimeOffset> LeftAt(EngagementTourData tour, DateTimeOffset now)
    {
        if (tour.StartedAt is not { } started) return [];
        var stillOpenAfter = tour.EndedAt is { } ended ? ended - ReconnectWindow : now - ReconnectWindow;
        var activeRowIds = tour.Rows.Select(r => r.RowId).ToHashSet();
        var result = new List<DateTimeOffset>();

        foreach (var group in tour.Sessions.Where(s => s.RosterRowId is not null).GroupBy(s => s.RosterRowId!.Value))
        {
            if (activeRowIds.Count > 0 && !activeRowIds.Contains(group.Key)) continue;
            var ordered = group.OrderBy(s => s.CreatedAt).ToList();
            if (WasRevokedDuringTour(ordered[^1], tour.EndedAt)) continue;
            var ends = ordered.Select(s => SessionEffectiveEnd(s, tour.EndedAt)).Where(at => at is not null).Select(at => at!.Value).ToList();
            if (ends.Count == 0) continue;
            var lastActive = ends.Max();
            if (lastActive >= stillOpenAfter || lastActive < started) continue;
            result.Add(lastActive);
        }

        // Legacy fallback when sessions lack RosterRowId (synthetic fixtures without row binding).
        var unbound = tour.Sessions.Where(s => s.RosterRowId is null).ToList();
        foreach (var session in unbound)
        {
            var at = SessionEffectiveEnd(session, tour.EndedAt);
            if (at is not { } leftAt || leftAt < started || leftAt >= stillOpenAfter) continue;
            if (unbound.Any(other => other.CreatedAt > leftAt && other.CreatedAt <= leftAt + ReconnectWindow)) continue;
            result.Add(leftAt);
        }

        return result;
    }

    private static List<AudienceSegmentView> Audience(IReadOnlyList<EngagementTourData> tours, IReadOnlyList<EngagementVoteData> countedVotes)
    {
        var rows = tours.SelectMany(tour => tour.Rows).ToList();
        var voters = countedVotes.Where(v => v.ChosenStopId is not null).Select(v => v.RowId).ToHashSet();
        var questions = tours.SelectMany(tour => tour.Events).Where(e => e.Type == TourEngagementEvents.QuestionAsked).ToList();
        return RowTypes.Concat(rows.Select(row => row.RowType)).Distinct()
            .Select(type => new AudienceSegmentView(type,
                rows.Count(row => row.RowType == type), rows.Count(row => row.RowType == type && row.Joined),
                rows.Count(row => row.RowType == type && voters.Contains(row.RowId)),
                questions.Count(q => q.RowType == type)))
            .ToList();
    }

    private static List<AudienceSegmentView> AggregateAudience(IReadOnlyList<IReadOnlyList<AudienceSegmentView>> perTour)
    {
        var all = perTour.SelectMany(list => list).ToList();
        return RowTypes.Concat(all.Select(item => item.RowType)).Distinct()
            .Select(type => new AudienceSegmentView(type,
                all.Where(a => a.RowType == type).Sum(a => a.AcceptedRows),
                all.Where(a => a.RowType == type).Sum(a => a.JoinedRows),
                all.Where(a => a.RowType == type).Sum(a => a.VotedRows),
                all.Where(a => a.RowType == type).Sum(a => a.Questions)))
            .ToList();
    }

    private static QuestionTotalsView Totals(IReadOnlyList<EngagementEventData> questions) => new(questions.Count,
        questions.Count(q => q.Phase == TourEngagementEvents.PhaseWaitingRoom),
        questions.Count(q => q.Phase != TourEngagementEvents.PhaseWaitingRoom),
        questions.Count(q => q.StopVisitId is not null), questions.Count(q => q.OutOfScope));

    private static bool OverDwell(int? actual, int? planned) => actual is { } a && planned is { } p && a >= p * 1.5 && a >= p + 60;
    private static bool ShortDwell(int? actual, int? planned) => actual is { } a && planned is { } p && p > 0 && a < p * 0.5;

    private static List<StopEngagementView> WithSignals(List<StopEngagementView> stops, int joined)
    {
        var mostQuestions = stops.Max(stop => (int?)stop.Questions) ?? 0;
        var mostLeft = stops.Max(stop => (int?)stop.ViewersLeft) ?? 0;
        var mostVoted = stops.Max(stop => (int?)stop.VotesReceived) ?? 0;
        return stops.Select(stop =>
        {
            var signals = new List<string>();
            if (stop.Outcome == EngagementStopOutcomes.Visited && mostQuestions >= 2 && stop.Questions == mostQuestions)
                signals.Add(EngagementSignals.MostQuestions);
            if (stop.Outcome == EngagementStopOutcomes.Visited && mostLeft >= 2 && stop.ViewersLeft == mostLeft && joined > 0 && stop.ViewersLeft * 5 >= joined)
                signals.Add(EngagementSignals.MostLeft);
            if (mostVoted >= 2 && stop.VotesReceived == mostVoted)
                signals.Add(EngagementSignals.MostVoted);
            if (OverDwell(stop.ActualDwellSeconds, stop.PlannedDwellSeconds))
                signals.Add(EngagementSignals.OverDwell);
            if (ShortDwell(stop.ActualDwellSeconds, stop.PlannedDwellSeconds))
                signals.Add(EngagementSignals.ShortDwell);
            if (stop.Outcome == EngagementStopOutcomes.Skipped)
                signals.Add(EngagementSignals.Skipped);
            return stop with { Signals = signals };
        }).ToList();
    }

    private static List<PoiEngagementView> WithSignals(List<PoiEngagementView> pois)
    {
        var asked = pois.Where(poi => poi.Visits > 0 && poi.Questions >= 2 && poi.QuestionsPerVisit is not null).ToList();
        var mostPerVisit = asked.Count == 0 ? -1 : asked.Max(poi => poi.QuestionsPerVisit!.Value);
        // FR-71: MOST_LEFT requires at least 2 departures AND at least 1/5 (20%) of joined viewers across visited tours.
        var eligibleLeft = pois.Where(poi => poi.Visits > 0 && poi.ViewersLeft >= 2 && poi.JoinedInVisitedTours > 0 && poi.ViewersLeft * 5 >= poi.JoinedInVisitedTours).ToList();
        var mostLeft = eligibleLeft.Count == 0 ? 0 : eligibleLeft.Max(poi => poi.ViewersLeft);
        var mostVoted = pois.Max(poi => (int?)poi.VotesReceived) ?? 0;
        return pois.Select(poi =>
        {
            var signals = new List<string>();
            if (poi.Visits > 0 && poi.Questions >= 2 && poi.QuestionsPerVisit == mostPerVisit)
                signals.Add(EngagementSignals.MostQuestions);
            if (mostLeft >= 2 && poi.ViewersLeft == mostLeft && poi.JoinedInVisitedTours > 0 && poi.ViewersLeft * 5 >= poi.JoinedInVisitedTours)
                signals.Add(EngagementSignals.MostLeft);
            if (mostVoted >= 2 && poi.VotesReceived == mostVoted)
                signals.Add(EngagementSignals.MostVoted);
            if (OverDwell(poi.AverageDwellSeconds, poi.AveragePlannedDwellSeconds))
                signals.Add(EngagementSignals.OverDwell);
            if (ShortDwell(poi.AverageDwellSeconds, poi.AveragePlannedDwellSeconds))
                signals.Add(EngagementSignals.ShortDwell);
            if (poi.Skips > 0 && poi.Skips * 2 >= poi.Tours)
                signals.Add(EngagementSignals.Skipped);
            if (poi.Visits >= 2 && poi.Questions == 0)
                signals.Add(EngagementSignals.NoQuestions);
            return poi with { Signals = signals };
        }).ToList();
    }

    /// <summary>
    /// Builds a factual timeline strictly from persisted TourEvents and TourStopVisits.
    /// Never synthesizes events that were not recorded, and never exposes viewer PII or question text.
    /// </summary>
    private static List<TourTimelineEventView> BuildTimeline(EngagementTourData tour, IReadOnlyList<StopEngagementView> stops)
    {
        var stopById = stops.ToDictionary(s => s.StopId, s => s.Name);
        var stopByOrder = stops.ToDictionary(s => s.PlannedOrder, s => s.Name);
        var visitById = tour.Visits.GroupBy(v => v.StopVisitId).ToDictionary(g => g.Key, g => g.First());

        string? ResolveStop(Guid? stopId, int? stopOrder, Guid? visitId)
        {
            if (stopId is { } sid && stopById.TryGetValue(sid, out var byId)) return byId;
            if (visitId is { } vid && visitById.TryGetValue(vid, out var visit) && stopById.TryGetValue(visit.StopId, out var byVisit)) return byVisit;
            if (stopOrder is { } ord && stopByOrder.TryGetValue(ord, out var byOrder)) return byOrder;
            return null;
        }

        var items = new List<(DateTimeOffset At, int TieBreaker, TourTimelineEventView Event)>();
        var index = 0;
        var arrivedVisitIds = new HashSet<Guid>();

        foreach (var e in tour.Events)
        {
            index++;
            switch (e.Type)
            {
                case TourLifecycleEvents.Started:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Lifecycle, e.At, ReasonCode: e.ReasonCode, Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.Departed:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Lifecycle, e.At)));
                    break;
                case TourLifecycleEvents.StopArrived:
                {
                    var name = ResolveStop(e.StopId, e.StopOrder, e.StopVisitId);
                    if (e.StopVisitId is { } vid) arrivedVisitIds.Add(vid);
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Stop, e.At, StopName: name)));
                    if (e.StopVisitId is { } visitId && visitById.TryGetValue(visitId, out var vr) && vr.BallotClosesAt is not null)
                        items.Add((e.At, index + 10_000, new("BALLOT_OPENED", TimelineCategories.Voting, e.At, StopName: name)));
                    break;
                }
                case TourLifecycleEvents.NextStopChosen:
                {
                    var winner = ResolveStop(e.WinnerStopId, e.StopOrder, null);
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Voting, e.At, StopName: winner, ReasonCode: e.ReasonCode, Votes: e.WinnerVotes)));
                    break;
                }
                case TourLifecycleEvents.StopSkipped:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Stop, e.At, StopName: ResolveStop(e.StopId, e.StopOrder, e.StopVisitId), Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.StopLocked:
                case TourLifecycleEvents.StopUnlocked:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Voting, e.At, StopName: ResolveStop(e.StopId, e.StopOrder, e.StopVisitId), Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.Paused:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Incident, e.At, Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.VideoFallbackStarted:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Incident, e.At, Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.VideoLiveRestored:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Recovery, e.At, Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.LegRejected:
                case TourLifecycleEvents.CommandExpired:
                case TourLifecycleEvents.CommandUnknown:
                case TourLifecycleEvents.BackendRestarted:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Incident, e.At, StopName: ResolveStop(e.StopId, e.StopOrder, e.StopVisitId), ReasonCode: e.ReasonCode, Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.LegTerminal when e.CommandOutcome is "FAILED" or "ABORTED" or "CANCELLED":
                    items.Add((e.At, index, new("LEG_FAILED", TimelineCategories.Incident, e.At, StopName: ResolveStop(e.StopId, e.StopOrder, e.StopVisitId), ReasonCode: e.CommandOutcome, Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.LegRetried:
                case TourLifecycleEvents.CommandReconciled:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Recovery, e.At, StopName: ResolveStop(e.StopId, e.StopOrder, e.StopVisitId), Note: e.ReasonNote)));
                    break;
                case TourLifecycleEvents.Completed:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Lifecycle, e.At)));
                    break;
                case TourLifecycleEvents.EndedEarly:
                    items.Add((e.At, index, new(e.Type, TimelineCategories.Incident, e.At, ReasonCode: e.ReasonCode, Note: e.ReasonNote ?? tour.EndReason)));
                    break;
            }
        }

        // Older voting Tours recorded before STOP_ARRIVED still have TourStopVisits rows.
        foreach (var v in tour.Visits.Where(v => v.Outcome == TourStopVisitOutcomes.Arrived && !arrivedVisitIds.Contains(v.StopVisitId)))
        {
            index++;
            var name = stopById.TryGetValue(v.StopId, out var n) ? n : null;
            items.Add((v.At, index, new(TourLifecycleEvents.StopArrived, TimelineCategories.Stop, v.At, StopName: name)));
            if (v.BallotClosesAt is not null)
                items.Add((v.At, index + 10_000, new("BALLOT_OPENED", TimelineCategories.Voting, v.At, StopName: name)));
        }

        return items.OrderBy(i => i.At).ThenBy(i => i.TieBreaker).Select(i => i.Event).ToList();
    }

    private static List<EngagementTrendPointView> BuildTrends(IReadOnlyList<TourEngagementView> views, DateTimeOffset from, DateTimeOffset to)
    {
        var withStart = views.Where(v => v.StartedAt is not null).ToList();
        if (withStart.Count == 0) return [];
        var spanDays = (to - from).TotalDays;

        (DateTimeOffset BucketStart, string Label) BucketOf(DateTimeOffset at)
        {
            var local = at.ToOffset(CampusOffset);
            if (spanDays <= 35)
            {
                var day = new DateTimeOffset(local.Year, local.Month, local.Day, 0, 0, 0, CampusOffset);
                return (day, $"{local.Day:00}/{local.Month:00}");
            }
            if (spanDays <= 120)
            {
                var diff = ((int)local.DayOfWeek + 6) % 7; // Monday = 0
                var monday = local.Date.AddDays(-diff);
                var weekStart = new DateTimeOffset(monday.Year, monday.Month, monday.Day, 0, 0, 0, CampusOffset);
                return (weekStart, $"Tuần {monday.Day:00}/{monday.Month:00}");
            }
            var monthStart = new DateTimeOffset(local.Year, local.Month, 1, 0, 0, 0, CampusOffset);
            return (monthStart, $"{local.Month:00}/{local.Year}");
        }

        return withStart
            .GroupBy(v => BucketOf(v.StartedAt!.Value))
            .OrderBy(g => g.Key.BucketStart)
            .Select(g =>
            {
                var groupTours = g.ToList();
                var accepted = groupTours.Sum(t => t.Audience.Sum(a => a.AcceptedRows));
                var joined = groupTours.Sum(t => t.Audience.Sum(a => a.JoinedRows));
                var qCount = groupTours.Sum(t => t.Questions.Total);
                var leftCount = groupTours.Sum(t => t.ViewersLeftDuringTour);
                return new EngagementTrendPointView(
                    g.Key.BucketStart, g.Key.Label, groupTours.Count,
                    groupTours.Count(t => t.OutcomeKind == EngagementTourOutcomes.Completed),
                    groupTours.Count(t => t.OutcomeKind == EngagementTourOutcomes.EndedEarly),
                    accepted, joined,
                    accepted == 0 ? null : Math.Round((double)joined / accepted, 3),
                    qCount,
                    Math.Round((double)qCount / groupTours.Count, 2),
                    leftCount);
            })
            .ToList();
    }
}
