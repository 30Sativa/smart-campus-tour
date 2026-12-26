using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.TourEngagement.Models;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.TourEngagement;

internal static class TourEngagementTimelineBuilder
{
    private static readonly TimeSpan CampusOffset = TimeSpan.FromHours(7);

    /// <summary>
    /// Builds a factual timeline strictly from persisted TourEvents and TourStopVisits.
    /// Never synthesizes events that were not recorded, and never exposes viewer PII or question text.
    /// </summary>
    public static List<TourTimelineEventView> BuildTimeline(EngagementTourData tour, IReadOnlyList<StopEngagementView> stops)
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

    public static List<EngagementTrendPointView> BuildTrends(IReadOnlyList<TourEngagementView> views, DateTimeOffset from, DateTimeOffset to)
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
