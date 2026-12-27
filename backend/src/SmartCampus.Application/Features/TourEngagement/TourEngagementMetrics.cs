using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.TourEngagement.Models;

namespace SmartCampus.Application.Features.TourEngagement;

internal static class TourEngagementMetrics
{
    private static readonly string[] RowTypes = ["INDIVIDUAL", "SHARED_VIEWING"];

    public static List<AudienceSegmentView> Audience(IReadOnlyList<EngagementTourData> tours, IReadOnlyList<EngagementVoteData> countedVotes)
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

    public static List<AudienceSegmentView> AggregateAudience(IReadOnlyList<IReadOnlyList<AudienceSegmentView>> perTour)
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

    public static QuestionTotalsView Totals(IReadOnlyList<EngagementEventData> questions) => new(questions.Count,
        questions.Count(q => q.Phase == TourEngagementEvents.PhaseWaitingRoom),
        questions.Count(q => q.Phase != TourEngagementEvents.PhaseWaitingRoom),
        questions.Count(q => q.StopVisitId is not null), questions.Count(q => q.OutOfScope));

    public static List<StopEngagementView> WithSignals(List<StopEngagementView> stops, int joined)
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

    public static List<PoiEngagementView> WithSignals(List<PoiEngagementView> pois)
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

    private static bool OverDwell(int? actual, int? planned) => actual is { } a && planned is { } p && a >= p * 1.5 && a >= p + 60;
    private static bool ShortDwell(int? actual, int? planned) => actual is { } a && planned is { } p && p > 0 && a < p * 0.5;
}
