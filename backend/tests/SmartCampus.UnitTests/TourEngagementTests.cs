using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourEngagement;
using SmartCampus.Application.Features.TourEngagement.Models;
using SmartCampus.Application.Features.TourEngagement.Queries.GetEngagementOverview;
using SmartCampus.Application.Features.TourEngagement.Queries.GetTourEngagement;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0071 &amp; Workflow E: the engagement report is computed from raw Tour facts with no viewer identity or question text.</summary>
public sealed class TourEngagementTests
{
    private static readonly DateTimeOffset Start = new(2026, 11, 20, 2, 0, 0, TimeSpan.Zero);
    private static readonly Guid RouteA = Guid.NewGuid(), RouteB = Guid.NewGuid();
    private static readonly Guid Library = Guid.NewGuid(), Lab = Guid.NewGuid(), Hall = Guid.NewGuid();
    private static readonly Guid LibraryPoi = Guid.NewGuid(), LabPoi = Guid.NewGuid(), HallPoi = Guid.NewGuid();
    private static readonly Guid VisitLibrary = Guid.NewGuid(), VisitLab = Guid.NewGuid();
    private static readonly Guid RowA = Guid.NewGuid(), RowB = Guid.NewGuid(), RowC = Guid.NewGuid(), Room = Guid.NewGuid();

    private static readonly EngagementStopData[] Stops =
    [
        new(Library, LibraryPoi, "Thư viện", 1, 120),
        new(Lab, LabPoi, "Phòng Lab", 2, 120),
        new(Hall, HallPoi, "Hội trường", 3, 60),
    ];

    private static EngagementEventData Arrived(Guid visit, Guid stop, int minute) =>
        new("STOP_ARRIVED", Start.AddMinutes(minute), visit, stop, null, null, null, false);

    private static EngagementEventData Closed(Guid visit, int minute) =>
        new("VISIT_CLOSED", Start.AddMinutes(minute), visit, null, null, null, null, false);

    private static EngagementEventData Asked(Guid? visit, int minute, string phase = "TOUR", bool outOfScope = false,
        string rowType = "INDIVIDUAL") =>
        new("STUDENT_QUESTION_ASKED", Start.AddMinutes(minute), visit, null, null, phase, rowType, outOfScope);

    /// <summary>
    /// Library 0'-2' (planned 2'), Lab 5'-10' (planned 2': over), Hall skipped, Tour ends at 15'. Three questions at the Lab,
    /// one at the Library, one in the waiting room. Two viewers leave at the Lab, one leaves and comes back.
    /// </summary>
    private static EngagementTourData Tour(DateTimeOffset? ended = null) => new(Guid.NewGuid(), "Tour sáng", "COMPLETED",
        Start, Start, ended ?? Start.AddMinutes(15), "Tuyến A", Stops,
        [new(RowA, "INDIVIDUAL", true), new(RowB, "INDIVIDUAL", true), new(RowC, "INDIVIDUAL", false), new(Room, "SHARED_VIEWING", true)],
        [
            new("TOUR_STARTED", Start, null, null, null, null, null, false),
            Asked(null, -5, "WAITING_ROOM"),
            Arrived(VisitLibrary, Library, 0), Asked(VisitLibrary, 1), Closed(VisitLibrary, 2),
            new("NEXT_STOP_CHOSEN", Start.AddMinutes(2), VisitLibrary, null, 2, null, null, false, ReasonCode: "VOTE", WinnerStopId: Lab, WinnerVotes: 2),
            Arrived(VisitLab, Lab, 5), Asked(VisitLab, 6), Asked(VisitLab, 7, outOfScope: true), Asked(VisitLab, 8, rowType: "SHARED_VIEWING"),
            Closed(VisitLab, 10),
            new("STOP_SKIPPED", Start.AddMinutes(11), null, null, 3, null, null, false, ReasonNote: "Đông người"),
            new("TOUR_COMPLETED", Start.AddMinutes(15), null, null, null, null, null, false),
        ],
        [new(VisitLibrary, Library, Start, "ARRIVED", Start.AddMinutes(2), Start.AddMinutes(2), Lab, "VOTE", 2)],
        [new(VisitLibrary, RowA, Lab), new(VisitLibrary, RowB, Lab), new(VisitLibrary, Room, Hall), new(VisitLibrary, RowC, null)],
        [
            new(Start.AddMinutes(-10), Start.AddMinutes(6), Start.AddMinutes(6), "LOGOUT", RowA),          // left at the Lab
            new(Start.AddMinutes(-10), Start.AddMinutes(7), Start.AddMinutes(12), "IDLE_TIMEOUT", RowB),   // stopped at the Lab
            new(Start.AddMinutes(-10), Start.AddMinutes(1), Start.AddMinutes(1), "LOGOUT", Room),          // left the Library ...
            new(Start.AddMinutes(1).AddSeconds(30), Start.AddMinutes(15), null, null, Room),               // ... and came back
        ],
        RouteId: RouteA, RouteRevisionId: Guid.NewGuid(), ViewerChoosesNextStop: true, PlannedDurationSeconds: 780);

    [Fact]
    public void Tour_PlacesQuestionsVotesAndDeparturesAtTheirStops_AndBuildsOverviewAndTimeline()
    {
        var view = TourEngagementCalculator.Build(Tour(), Start.AddHours(1));

        Assert.Equal(EngagementTourOutcomes.Completed, view.OutcomeKind);
        Assert.Equal(780, view.PlannedDurationSeconds);
        Assert.Equal(900, view.ActualDurationSeconds);
        Assert.Equal((2, 1, 0), (view.VisitedStops, view.SkippedStops, view.NotReachedStops));
        Assert.Equal(0.667, view.RouteCompletionRate);
        Assert.Equal(0.75, view.JoinRate);
        Assert.Equal(1.0, view.VotingParticipationRate);
        Assert.Equal(1, view.BallotsOpened);
        Assert.Equal(RouteA, view.RouteId);

        Assert.Equal(new[] { "VISITED", "VISITED", "SKIPPED" }, view.Stops.Select(stop => stop.Outcome));
        var library = view.Stops[0];
        var lab = view.Stops[1];
        Assert.Equal((1, 120, 0, 1, 3, 0, 0, true, false), (library.VisitOrder!.Value, library.ActualDwellSeconds!.Value,
            library.DwellDifferenceSeconds!.Value, library.Questions, library.BallotVoters, library.VotesReceived,
            library.ViewersLeft, library.BallotOpened, library.EligibleAsVoteCandidate));
        Assert.Equal((2, 300, 180, 3, 0, 2, 2, false, true), (lab.VisitOrder!.Value, lab.ActualDwellSeconds!.Value,
            lab.DwellDifferenceSeconds!.Value, lab.Questions, lab.BallotVoters, lab.VotesReceived,
            lab.ViewersLeft, lab.BallotOpened, lab.EligibleAsVoteCandidate));
        Assert.Equal(1, view.Stops[2].VotesReceived);
        Assert.Equal(2, view.ViewersLeftDuringTour);

        Assert.Contains(EngagementSignals.MostQuestions, lab.Signals);
        Assert.Contains(EngagementSignals.MostLeft, lab.Signals);
        Assert.Contains(EngagementSignals.MostVoted, lab.Signals);
        Assert.Contains(EngagementSignals.OverDwell, lab.Signals);
        Assert.Empty(library.Signals);
        Assert.Equal(new[] { EngagementSignals.Skipped }, view.Stops[2].Signals);

        Assert.NotNull(view.Timeline);
        Assert.Equal(
            ["TOUR_STARTED", "STOP_ARRIVED", "BALLOT_OPENED", "NEXT_STOP_CHOSEN", "STOP_ARRIVED", "STOP_SKIPPED", "TOUR_COMPLETED"],
            view.Timeline!.Select(e => e.Type));
        Assert.Equal("Phòng Lab", view.Timeline![3].StopName);
        Assert.Equal(2, view.Timeline![3].Votes);
    }

    [Fact]
    public void Tour_SplitsParticipationByInvitationType_AndQuestionsByPhase()
    {
        var view = TourEngagementCalculator.Build(Tour(), Start.AddHours(1));

        var individual = view.Audience.Single(a => a.RowType == "INDIVIDUAL");
        var shared = view.Audience.Single(a => a.RowType == "SHARED_VIEWING");
        Assert.Equal((3, 2, 2, 4), (individual.AcceptedRows, individual.JoinedRows, individual.VotedRows, individual.Questions));
        Assert.Equal((1, 1, 1, 1), (shared.AcceptedRows, shared.JoinedRows, shared.VotedRows, shared.Questions));
        Assert.Equal(new QuestionTotalsView(5, 1, 4, 4, 1), view.Questions);
    }

    [Fact]
    public void CancelledBeforeStart_HasEmptyMetricsAndNoTimelineFabrication()
    {
        var cancelled = new EngagementTourData(Guid.NewGuid(), "Tour hủy", "CANCELLED",
            Start, null, Start.AddHours(-2), "Tuyến A", Stops,
            [new(RowA, "INDIVIDUAL", false), new(Room, "SHARED_VIEWING", false)],
            [], [], [], [], RouteId: RouteA, EndReason: "Trường dời lịch");

        var view = TourEngagementCalculator.Build(cancelled, Start.AddHours(1));

        Assert.Equal(EngagementTourOutcomes.CancelledBeforeStart, view.OutcomeKind);
        Assert.Equal("Trường dời lịch", view.EndReason);
        Assert.Null(view.ActualDurationSeconds);
        Assert.Equal(0, view.VisitedStops);
        Assert.Equal(3, view.NotReachedStops);
        Assert.Equal(0, view.ViewersLeftDuringTour);
        Assert.Equal(0, view.Questions.Total);
        Assert.All(view.Stops, stop =>
        {
            Assert.Equal("NOT_REACHED", stop.Outcome);
            Assert.Empty(stop.Signals);
        });
        Assert.Empty(view.Timeline!);
    }

    [Fact]
    public void EndedEarlyTour_CapturesIncidentsPartialCompletionAndUnvisitedStops()
    {
        var endedEarly = Tour() with
        {
            State = "CANCELLED",
            EndedAt = Start.AddMinutes(4),
            EndReason = "Robot kẹt bánh",
            Events =
            [
                new("TOUR_STARTED", Start, null, null, null, null, null, false),
                Arrived(VisitLibrary, Library, 0),
                Closed(VisitLibrary, 1), // 60s vs 120s -> 50% (not short); let's test short dwell at 40s below
                new("VIDEO_FALLBACK_STARTED", Start.AddMinutes(2), null, null, null, null, null, false, ReasonNote: "Mất hình camera"),
                new("LEG_TERMINAL", Start.AddMinutes(3), null, null, 2, null, null, false, CommandOutcome: "FAILED", ReasonNote: "Lỗi dẫn đường"),
                new("TOUR_ENDED_EARLY", Start.AddMinutes(4), null, null, null, null, null, false, ReasonNote: "Robot kẹt bánh"),
            ],
            Visits = [],
            Votes = [],
            Sessions = [],
            ViewerChoosesNextStop = false,
        };

        var view = TourEngagementCalculator.Build(endedEarly, Start.AddHours(1));

        Assert.Equal(EngagementTourOutcomes.EndedEarly, view.OutcomeKind);
        Assert.Equal("Robot kẹt bánh", view.EndReason);
        Assert.Equal(240, view.ActualDurationSeconds);
        Assert.Equal((1, 0, 2), (view.VisitedStops, view.SkippedStops, view.NotReachedStops));
        Assert.Equal(0.333, view.RouteCompletionRate);
        Assert.Null(view.VotingParticipationRate);
        Assert.All(view.Stops, s => Assert.False(s.EligibleAsVoteCandidate));
        Assert.Equal(["TOUR_STARTED", "STOP_ARRIVED", "VIDEO_FALLBACK_STARTED", "LEG_FAILED", "TOUR_ENDED_EARLY"],
            view.Timeline!.Select(e => e.Type));
    }

    [Fact]
    public void TourWithNoViewersAndNoVotes_ProducesNullRatesAndNoFalseSignals()
    {
        var noViewers = new EngagementTourData(Guid.NewGuid(), "Tour thử nghiệm", "COMPLETED",
            Start, Start, Start.AddMinutes(6), "Tuyến A", Stops,
            [],
            [
                Arrived(VisitLibrary, Library, 0),
                new("VISIT_CLOSED", Start.AddSeconds(40), VisitLibrary, null, null, null, null, false), // 40s < 60s -> SHORT_DWELL
            ],
            [], [], [], RouteId: RouteA, ViewerChoosesNextStop: true);

        var view = TourEngagementCalculator.Build(noViewers, Start.AddHours(1));

        Assert.Null(view.JoinRate);
        Assert.Null(view.VotingParticipationRate);
        Assert.Equal(0, view.ViewersLeftDuringTour);
        Assert.Equal([EngagementSignals.ShortDwell], view.Stops[0].Signals);
        Assert.Equal(-80, view.Stops[0].DwellDifferenceSeconds);
        Assert.Empty(view.Stops[1].Signals);
        Assert.Empty(view.Stops[2].Signals);
    }

    [Fact]
    public void DepartureTracking_IsolatesPerViewerRow_HandlesReconnect_AndStaysInvariantAfter30DayRetention()
    {
        // RowA leaves at 6' and never comes back. RowB joins at 6'30" (within 2' of RowA leaving!) and stays to end.
        // RowC drops at 1', reconnects at 5' (>2 min later), and leaves at 8' -> counted ONCE at 8' (not twice!).
        // Room stays until end; 31 days later retention sets EndReason = INVITATION_REVOKED with EndedAt = Start + 31 days.
        var rowD = Guid.NewGuid();
        var tourBeforeRetention = Tour() with
        {
            Rows =
            [
                new(RowA, "INDIVIDUAL", true),
                new(RowB, "INDIVIDUAL", true),
                new(RowC, "INDIVIDUAL", true),
                new(Room, "SHARED_VIEWING", true),
                new(rowD, "INDIVIDUAL", true, RevokedDuringTour: true),
            ],
            Sessions =
            [
                new(Start.AddMinutes(-5), Start.AddMinutes(6), null, null, RowA),                              // closed tab at Lab (unclosed session!)
                new(Start.AddMinutes(6).AddSeconds(30), Start.AddMinutes(15), null, null, RowB),               // different viewer joins 30s later
                new(Start.AddMinutes(-5), Start.AddMinutes(1), Start.AddMinutes(1), "LOGOUT", RowC),           // leaves Library
                new(Start.AddMinutes(5), Start.AddMinutes(8), Start.AddMinutes(8), "LOGOUT", RowC),            // returns at Lab, leaves at 8'
                new(Start.AddMinutes(-5), Start.AddMinutes(15), null, null, Room),                             // stays to end
                new(Start.AddMinutes(-5), Start.AddMinutes(3), Start.AddMinutes(3), "INVITATION_REVOKED", rowD), // revoked mid-tour
            ],
            Votes =
            [
                new(VisitLibrary, RowA, Hall),     // changed vote from Hall -> Lab
                new(VisitLibrary, RowA, Lab),
                new(VisitLibrary, rowD, Hall),     // revoked during tour -> must not count!
            ],
        };

        var before = TourEngagementCalculator.Build(tourBeforeRetention, Start.AddHours(1));

        // RowA (6') and RowC (8') both left during Lab (5'-10'). RowB joining at 6'30" did NOT erase RowA's departure.
        // RowC leaving twice was counted only ONCE at its final exit (8'). rowD was revoked mid-tour -> not counted.
        Assert.Equal(2, before.ViewersLeftDuringTour);
        Assert.Equal(0, before.Stops[0].ViewersLeft);
        Assert.Equal(2, before.Stops[1].ViewersLeft);
        // Vote change did not double count; revoked-during-tour rowD vote was excluded.
        Assert.Equal(1, before.Stops[0].BallotVoters);
        Assert.Equal(1, before.Stops[1].VotesReceived);
        Assert.Equal(0, before.Stops[2].VotesReceived);

        // Simulate 30-day retention (ADR-0077): unclosed sessions get EndedAt = Start + 31 days and EndReason = INVITATION_REVOKED.
        var retentionAt = Start.AddDays(31);
        var tourAfterRetention = tourBeforeRetention with
        {
            Sessions = tourBeforeRetention.Sessions
                .Select(s => s.EndedAt is null ? s with { EndedAt = retentionAt, EndReason = "INVITATION_REVOKED" } : s)
                .ToList(),
        };
        var after = TourEngagementCalculator.Build(tourAfterRetention, retentionAt.AddMinutes(5));

        Assert.Equal(before.ViewersLeftDuringTour, after.ViewersLeftDuringTour);
        Assert.Equal(before.Stops.Select(s => s.ViewersLeft), after.Stops.Select(s => s.ViewersLeft));
        Assert.Equal(before.Stops.Select(s => s.VotesReceived), after.Stops.Select(s => s.VotesReceived));
        Assert.Equal(before.Audience, after.Audience);
    }

    [Fact]
    public void RunningTour_DoesNotCountViewersStillWatching_AndLeavesTheOpenVisitUnmeasured()
    {
        var data = Tour() with
        {
            State = "RUNNING", EndedAt = null,
            Events = [Arrived(VisitLibrary, Library, 0), Asked(VisitLibrary, 1)],
            Sessions = [new(Start.AddMinutes(-10), Start.AddMinutes(4), null, null, RowA)],
        };
        var view = TourEngagementCalculator.Build(data, Start.AddMinutes(5));

        Assert.Equal(EngagementTourOutcomes.Running, view.OutcomeKind);
        Assert.Equal(0, view.ViewersLeftDuringTour);
        Assert.Null(view.Stops[0].ActualDwellSeconds);
        Assert.Null(view.Stops[0].DwellDifferenceSeconds);
        Assert.Equal("NOT_REACHED", view.Stops[1].Outcome);
    }

    [Fact]
    public void VotingTourWithoutArrivalEvents_FallsBackToItsVisitRows()
    {
        var data = Tour() with
        {
            Events = [Closed(VisitLibrary, 3)],
            Visits = [new(VisitLibrary, Library, Start, "ARRIVED", Start.AddMinutes(2)), new(Guid.NewGuid(), Hall, Start.AddMinutes(4), "SKIPPED")],
        };
        var view = TourEngagementCalculator.Build(data, Start.AddHours(1));

        Assert.Equal(180, view.Stops[0].ActualDwellSeconds);
        Assert.Equal("SKIPPED", view.Stops[2].Outcome);
        Assert.Contains(view.Timeline!, e => e.Type == "STOP_ARRIVED" && e.StopName == "Thư viện");
        Assert.Contains(view.Timeline!, e => e.Type == "BALLOT_OPENED" && e.StopName == "Thư viện");
    }

    [Fact]
    public void Overview_AggregatesEachPoiAcrossRouteRevisions_ComputesCompletionVotingAndTrends()
    {
        var newer = Tour();
        // Older tour uses a renamed revision of Library with different planned dwell and a non-voting route, ended early.
        var older = Tour() with
        {
            Id = Guid.NewGuid(), State = "CANCELLED", StartedAt = Start.AddDays(-2), EndedAt = Start.AddDays(-2).AddMinutes(10),
            RouteId = RouteB, RouteName = "Tuyến B", ViewerChoosesNextStop = false,
            Stops = [Stops[0] with { Name = "Thư viện cũ", PlannedDwellSeconds = 120 }, Stops[1] with { PlannedDwellSeconds = 120 }, Stops[2] with { PlannedDwellSeconds = 300 }],
            Events = [Arrived(VisitLibrary, Library, 0), Closed(VisitLibrary, 2), Arrived(VisitLab, Lab, 3), Asked(VisitLab, 4), Closed(VisitLab, 5)],
            Visits = [], Votes = [], Sessions = [],
        };
        var view = TourEngagementCalculator.Overview([newer, older], Start.AddDays(-7), Start.AddDays(1), false, Start.AddHours(1),
            cancelledBeforeStartCount: 1, periodRoutes: [new(RouteA, "Tuyến A"), new(RouteB, "Tuyến B")]);

        Assert.Equal(2, view.TourCount);
        Assert.Equal((1, 1, 1, 3), (view.CompletedTourCount, view.EndedEarlyTourCount, view.CancelledBeforeStartTourCount, view.TotalScheduledTourCount));
        Assert.Equal(0.333, view.CompletionRate);
        Assert.Equal(0.5, view.ExecutedCompletionRate);
        Assert.Equal(0.75, view.JoinRate);
        Assert.Equal(3.0, view.QuestionsPerTour);
        // VotingParticipationRate is calculated ONLY over the 1 voting tour (3/3 = 1.0), not diluted by the non-voting tour!
        Assert.Equal(1, view.VotingTourCount);
        Assert.Equal(1.0, view.VotingParticipationRate);

        Assert.Equal(new[] { LabPoi, LibraryPoi, HallPoi }, view.Pois.Select(poi => poi.PoiId));
        var lab = view.Pois[0];
        Assert.Equal((2, 2, 4, 2.0, 210, 120, 90), (lab.Tours, lab.Visits, lab.Questions, lab.QuestionsPerVisit!.Value,
            lab.AverageDwellSeconds!.Value, lab.AveragePlannedDwellSeconds!.Value, lab.AverageDwellDifferenceSeconds!.Value));
        Assert.Contains(EngagementSignals.MostQuestions, lab.Signals);
        Assert.Contains(EngagementSignals.MostLeft, lab.Signals); // 2 left / 6 joined in visited tours = 33.3% >= 20%
        var library = view.Pois[1];
        Assert.Equal("Thư viện", library.Name); // the newest Tour's name
        var hall = view.Pois[2];
        Assert.Equal((0, 1, 1), (hall.Visits, hall.Skips, hall.NotReached));
        Assert.Null(hall.QuestionsPerVisit); // Never visited -> null, NOT 0!
        Assert.Equal(0.5, hall.SkipRate);
        Assert.Contains(EngagementSignals.Skipped, hall.Signals);
        Assert.DoesNotContain(EngagementSignals.NoQuestions, hall.Signals); // Never visited -> must NOT get NO_QUESTIONS!

        Assert.Equal(new[] { newer.Id, older.Id }, view.Tours.Select(row => row.TourId));
        Assert.Equal(2, view.Trends!.Count);
        Assert.True(view.Trends![0].BucketStart < view.Trends![1].BucketStart);
        Assert.Equal(2, view.Routes!.Count);
        Assert.Equal(2, lab.RouteCount);
    }

    [Fact]
    public void VotingRouteWithNoOpenedBallot_LeavesVotingParticipationNull_AndDoesNotDilutePeriodOverview()
    {
        // Voting route that ended before reaching Stop 1 -> 0 ballots opened; Viewers had zero chance to vote.
        var noBallotTour = Tour() with
        {
            Id = Guid.NewGuid(), State = "CANCELLED", EndedAt = Start.AddMinutes(2), EndReason = "Lỗi khởi hành",
            ViewerChoosesNextStop = true, Events = [new("TOUR_STARTED", Start, null, null, null, null, null, false)],
            Visits = [], Votes = [], Sessions = [],
        };
        var single = TourEngagementCalculator.Build(noBallotTour, Start.AddHours(1));
        Assert.Equal(0, single.BallotsOpened);
        Assert.Null(single.VotingParticipationRate);
        Assert.All(single.Stops, stop => Assert.False(stop.EligibleAsVoteCandidate));

        // Period overview with 1 real ballot tour (3/3 = 100%) + 1 voting-route tour that opened 0 ballots:
        // VotingParticipationRate MUST remain 100% (1.0), NOT diluted to 50%!
        var overview = TourEngagementCalculator.Overview([Tour(), noBallotTour], Start.AddDays(-1), Start.AddDays(1), false, Start.AddHours(1));
        Assert.Equal(1, overview.VotingTourCount);
        Assert.Equal(1.0, overview.VotingParticipationRate);
    }

    [Fact]
    public void Overview_WhenFilteredByOutcome_OmitsTautologicalCompletionRate()
    {
        var filtered = TourEngagementCalculator.Overview([Tour()], Start.AddDays(-1), Start.AddDays(1), false, Start.AddHours(1),
            cancelledBeforeStartCount: 0, periodRoutes: null, outcomeFiltered: true);
        Assert.Null(filtered.CompletionRate);
        Assert.Null(filtered.ExecutedCompletionRate);
    }

    [Fact]
    public void RemovedOrUnknownRows_VotesAndSessionsAreNeverCounted()
    {
        var removedRow = Guid.NewGuid();
        var tour = Tour() with
        {
            Rows = [], // no active accepted rows remain
            Votes = [new(VisitLibrary, removedRow, Lab)],
            Sessions = [new(Start.AddMinutes(-5), Start.AddMinutes(6), Start.AddMinutes(6), "LOGOUT", removedRow)],
        };
        var view = TourEngagementCalculator.Build(tour, Start.AddHours(1));
        Assert.Equal(0, view.Stops[0].BallotVoters);
        Assert.Equal(0, view.Stops[1].VotesReceived);

        // When active rows exist, sessions belonging to an inactive/unknown row must not inflate ViewersLeft above JoinedRows.
        var withOneActiveRow = Tour() with
        {
            Rows = [new(RowA, "INDIVIDUAL", true)],
            Sessions =
            [
                new(Start.AddMinutes(-5), Start.AddMinutes(15), null, null, RowA),
                new(Start.AddMinutes(-5), Start.AddMinutes(6), Start.AddMinutes(6), "LOGOUT", removedRow),
            ],
            Votes = [new(VisitLibrary, removedRow, Lab)],
        };
        var view2 = TourEngagementCalculator.Build(withOneActiveRow, Start.AddHours(1));
        Assert.Equal(0, view2.ViewersLeftDuringTour);
        Assert.Equal(0, view2.Stops[1].VotesReceived);
    }

    [Fact]
    public void Overview_Enforces20PercentThresholdForMostLeft_AndMatchedPlannedDwellForOverDwell()
    {
        // 11 joined viewers across 2 tours, 2 left at Lab (2/11 = 18.2% < 20%) -> MOST_LEFT must NOT fire!
        var bigRows = Enumerable.Range(0, 11).Select(_ => new EngagementRowData(Guid.NewGuid(), "INDIVIDUAL", true)).ToList();
        var t1 = Tour() with
        {
            Rows = bigRows,
            Stops = [Stops[0] with { PlannedDwellSeconds = 60 }, Stops[1], Stops[2]],
            Events = [Arrived(VisitLibrary, Library, 0), Closed(VisitLibrary, 2)], // 120s vs 60s -> OVER_DWELL (2x and +60s)
            Visits = [], Votes = [],
            Sessions =
            [
                new(Start.AddMinutes(-5), Start.AddMinutes(1), Start.AddMinutes(1), "LOGOUT", bigRows[0].RowId),
                new(Start.AddMinutes(-5), Start.AddMinutes(1), Start.AddMinutes(1), "LOGOUT", bigRows[1].RowId),
            ],
        };
        // Second tour skips Library, which had a much higher planned dwell of 600s in revision 2.
        // Matched planned dwell for Library's measured visits must stay 60s (NOT averaged with skipped 600s!).
        var t2 = Tour() with
        {
            Id = Guid.NewGuid(), Rows = bigRows,
            Stops = [Stops[0] with { PlannedDwellSeconds = 600 }, Stops[1], Stops[2]],
            Events = [new("STOP_SKIPPED", Start.AddMinutes(1), null, null, 1, null, null, false)],
            Visits = [], Votes = [], Sessions = [],
        };

        var view = TourEngagementCalculator.Overview([t1, t2], Start.AddDays(-7), Start.AddDays(1), false, Start.AddHours(1));
        var library = view.Pois.Single(p => p.PoiId == LibraryPoi);

        Assert.DoesNotContain(EngagementSignals.MostLeft, library.Signals);
        Assert.Equal(120, library.AverageDwellSeconds);
        Assert.Equal(60, library.AveragePlannedDwellSeconds);
        Assert.Contains(EngagementSignals.OverDwell, library.Signals);
    }

    [Fact]
    public void Overview_FlagsAPoiNobodyAsksAbout_AndHandlesEmptyPeriodGracefully()
    {
        var quiet = Tour() with { Events = [Arrived(VisitLibrary, Library, 0), Closed(VisitLibrary, 2)], Votes = [], Sessions = [] };
        var view = TourEngagementCalculator.Overview([quiet, quiet with { Id = Guid.NewGuid() }], Start.AddDays(-1), Start.AddDays(1), false,
            Start.AddHours(1));
        Assert.Contains(EngagementSignals.NoQuestions, view.Pois.Single(poi => poi.PoiId == LibraryPoi).Signals);

        var empty = TourEngagementCalculator.Overview([], Start, Start.AddDays(1), false, Start);
        Assert.Equal(0, empty.TourCount);
        Assert.Null(empty.JoinRate);
        Assert.Null(empty.CompletionRate);
        Assert.Empty(empty.Pois);
        Assert.Empty(empty.Trends!);

        var onlyCancelled = TourEngagementCalculator.Overview([], Start, Start.AddDays(1), false, Start, cancelledBeforeStartCount: 2);
        Assert.Equal((0, 2, 2, 0.0), (onlyCancelled.TourCount, onlyCancelled.CancelledBeforeStartTourCount,
            onlyCancelled.TotalScheduledTourCount, onlyCancelled.CompletionRate!.Value));
        Assert.Null(onlyCancelled.JoinRate);
    }

    [Fact]
    public async Task OverviewHandler_ReadsOneMoreThanItReports_ToSayItIsTruncated()
    {
        var reader = new FakeReader { Tours = Enumerable.Range(0, GetEngagementOverviewQueryHandler.MaxTours + 1).Select(_ => Tour()).ToList() };
        var handler = new GetEngagementOverviewQueryHandler(reader, TimeProvider.System);

        var view = await handler.Handle(new GetEngagementOverviewQuery(Start.AddDays(-1), Start.AddDays(1)), CancellationToken.None);

        Assert.True(view.Truncated);
        Assert.Equal(GetEngagementOverviewQueryHandler.MaxTours, view.TourCount);
        Assert.Equal(GetEngagementOverviewQueryHandler.MaxTours + 1, reader.AskedFor);
    }

    [Fact]
    public async Task TourHandler_UnknownTour_IsNotFound()
    {
        var handler = new GetTourEngagementQueryHandler(new FakeReader(), TimeProvider.System);
        await Assert.ThrowsAsync<NotFoundException>(() => handler.Handle(new GetTourEngagementQuery(Guid.NewGuid()), CancellationToken.None));
    }

    [Theory]
    [InlineData(0, null, false)]
    [InlineData(-1, null, false)]
    [InlineData(366, null, true)]
    [InlineData(367, null, false)]
    [InlineData(30, "COMPLETED", true)]
    [InlineData(30, "ENDED_EARLY", true)]
    [InlineData(30, "INVALID", false)]
    public void OverviewValidator_NeedsAnOrderedRangeOfAtMostAYear_AndValidOutcome(int days, string? outcome, bool valid)
    {
        var result = new GetEngagementOverviewQueryValidator().Validate(new GetEngagementOverviewQuery(Start, Start.AddDays(days), null, outcome));
        Assert.Equal(valid, result.IsValid);
    }

    private sealed class FakeReader : ITourEngagementReader
    {
        public List<EngagementTourData> Tours { get; init; } = [];
        public int AskedFor { get; private set; }

        public Task<EngagementTourData?> LoadAsync(Guid tourId, CancellationToken ct) =>
            Task.FromResult(Tours.FirstOrDefault(tour => tour.Id == tourId));

        public Task<IReadOnlyList<EngagementTourData>> ListEndedAsync(DateTimeOffset from, DateTimeOffset to, int max, CancellationToken ct)
        {
            AskedFor = max;
            return Task.FromResult<IReadOnlyList<EngagementTourData>>(Tours.Take(max).ToList());
        }
    }
}
