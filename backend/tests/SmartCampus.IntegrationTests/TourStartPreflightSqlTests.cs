using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Tours.Commands.StartTour;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Queries.GetTourStartChecks;
using SmartCampus.Domain.Entities;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// The M2.1 Start preflight (ADR-0042, architecture §3.2): every check reads real data, and Start always refuses
/// without writing anything.
/// </summary>
public sealed class TourStartPreflightSqlTests
{
    private const string Transport = "commandTransportEnabled";

    [SchemaV11Fact]
    public async Task EveryCheckPasses_OnlyTheTransportBlocks_AndStartWritesNothing()
    {
        await using var w = await World.Create();
        var checks = await w.Checks();
        Assert.False(checks.CanStart);
        Assert.Equal([Transport], checks.BlockedBy);
        Assert.All(checks.Checks.Where(c => c.Id != Transport), c => Assert.True(c.Passed, c.Id));
        Assert.Contains(checks.Checks, c => c is { Id: "callerIsOperator", Passed: true });
        Assert.DoesNotContain(checks.Checks, c => c.Source == "OPERATOR_CONFIRMATION");
        Assert.Equal(["DB", "TELEMETRY", "CONSOLE", "CONFIG"], checks.Checks.Select(c => c.Source).Distinct().OrderBy(Order));
        Assert.Contains(checks.Checks, c => c is { Id: "noUnresolvedCommand", Passed: true });
        Assert.Contains(checks.Checks, c => c is { Id: "batteryInfo", Passed: true, Source: "TELEMETRY" } && c.Detail.Contains("80"));

        var before = await w.State();
        var refused = await w.StartRefused();
        Assert.Equal("COMMAND_TRANSPORT_DISABLED", refused.Code);
        Assert.Equal([Transport], refused.BlockedBy);
        Assert.Equal(4, refused.Checks!.Count(c => c is { Source: "OPERATOR_CONFIRMATION", Passed: true }));
        Assert.Equal(before, await w.State());
    }

    [SchemaV11Fact]
    public async Task ARetiredRoutePoi_DoesNotBlockStartingAReadyTour()
    {
        // ADR-0062: retiring a POI stops new Tours on its routes, not the Tours already created on them.
        await using var w = await World.Create();
        var poi = await TourRetiredPoiSqlTests.RoutePoi(w.H, "Thư viện");
        await w.H.Send(new RetirePoiProposalCommand(w.H.StaffId, poi.Id, new(Guid.NewGuid(), poi.RowVersion)));
        var checks = await w.Checks();
        Assert.Equal([Transport], checks.BlockedBy);
        Assert.All(checks.Checks.Where(c => c.Id != Transport), c => Assert.True(c.Passed, c.Id));
        Assert.Equal("COMMAND_TRANSPORT_DISABLED", (await w.StartRefused()).Code);
    }

    [SchemaV11Fact]
    public async Task ARouteWithoutApprovedNarration_DoesNotBlockStartingAReadyTour()
    {
        // A route saved before ADR-0060 takes no new Tour; a READY Tour on it still starts as before.
        await using var w = await World.Create();
        await w.H.Database.ExecuteAsync($"UPDATE dbo.RouteRevisionStops SET NarrationRevisionId = NULL WHERE RouteRevisionId = '{w.H.Route.RevisionId}';");
        var checks = await w.Checks();
        Assert.Equal([Transport], checks.BlockedBy);
        Assert.Equal("COMMAND_TRANSPORT_DISABLED", (await w.StartRefused()).Code);
    }

    [SchemaV11Fact]
    public async Task ALegacyNewestCheckOnAnotherMap_BlocksStart_WithTheReadinessReason()
    {
        await using var w = await World.Create();
        var other = await w.H.Send(new CreateMapVersionCommand(w.H.TechnicalId, new("other", "Other", Guid.NewGuid(), MapPackageStamp.Stamp(TourReadySqlTests.MapPackage("other"), "other", 1))));

        // ADR-0066: the robot still holds the route's map, so only the readiness row fails.
        var checks = await w.AssertBlocked(["robotEligibleForRoute"], RobotIntegritySqlTests.LegacyCheckSql(other.Id, TourReadySqlTests.Robot),
            $"DELETE dbo.MapDeploymentChecks WHERE MapVersionId = '{other.Id}';");

        // Round 3: the reason names what to do on the map the robot holds.
        Assert.Equal(await RobotReadinessTestSupport.NotCheckedOnAssignedMapAsync(w.H.Database.ConnectionString, TourReadySqlTests.Robot,
                "Pilot · pilot · phiên bản 1"),
            Assert.Single(checks.Checks, check => check.Id == "robotEligibleForRoute").Detail);
    }

    [SchemaV11Fact]
    public async Task EachDatabaseCheck_FailsAlone_WithItsOwnId()
    {
        await using var w = await World.Create();
        await w.AssertBlocked(["tourReady"], "UPDATE dbo.Tours SET State = 'SCHEDULED';", "UPDATE dbo.Tours SET State = 'READY';");
        await w.AssertBlocked(["robotEligibleForRoute"],
            "UPDATE dbo.Robots SET FirstAcceptedSyncAt = NULL, FirstAcceptedMapKey = NULL, FirstAcceptedFrameId = NULL;",
            "UPDATE dbo.Robots SET FirstAcceptedSyncAt = SYSDATETIMEOFFSET(), FirstAcceptedMapKey = 'pilot', FirstAcceptedFrameId = 'map';");
        // ADR-0066: the assignment is part of the readiness rule, so an unassigned robot also fails robotEligibleForRoute.
        await w.AssertBlocked(["robotEligibleForRoute", "robotMapMatchesRoute"],
            "UPDATE dbo.Robots SET AssignedMapVersionId = NULL, AssignedAreaKey = NULL, MapAssignedAt = NULL, MapAssignedByUserId = NULL;", w.AssignMapSql);
        // Inspection is its own check; the open-incident stand-in does not report it again (ADR-0042 open decision 3, refined).
        await w.AssertBlocked(["robotNotNeedsInspection"],
            "UPDATE dbo.Robots SET NeedsInspection = 1;", "UPDATE dbo.Robots SET NeedsInspection = 0;");
        await w.AssertBlocked(["robotNotHeldByOtherTour"],
            $"UPDATE dbo.Robots SET CurrentTourId = '{w.OtherTourId}';", "UPDATE dbo.Robots SET CurrentTourId = NULL;");
        // A RUNNING Tour assigned to the robot needing assistance is an open incident even without CurrentTourId.
        await w.AssertBlocked(["noOpenIncident"],
            $"UPDATE dbo.Tours SET State = 'RUNNING', AssignedRobotId = (SELECT Id FROM dbo.Robots), OperationalStatus = 'NEEDS_ASSISTANCE' WHERE Id = '{w.OtherTourId}';",
            $"UPDATE dbo.Tours SET State = 'SCHEDULED', AssignedRobotId = NULL, OperationalStatus = NULL WHERE Id = '{w.OtherTourId}';");
        // Held by another Tour that needs assistance: two independent facts, each reported once.
        await w.AssertBlocked(["robotNotHeldByOtherTour", "noOpenIncident"],
            $"""
            UPDATE dbo.Tours SET OperationalStatus = 'NEEDS_ASSISTANCE' WHERE Id = '{w.OtherTourId}';
            UPDATE dbo.Robots SET CurrentTourId = '{w.OtherTourId}';
            """,
            $"""
            UPDATE dbo.Robots SET CurrentTourId = NULL;
            UPDATE dbo.Tours SET OperationalStatus = NULL WHERE Id = '{w.OtherTourId}';
            """);
        await w.AssertBlocked(["robotDispatchEnabled"], "UPDATE dbo.Robots SET IsDispatchEnabled = 0;", "UPDATE dbo.Robots SET IsDispatchEnabled = 1;");
        await w.AssertBlocked(["noPendingDecisions"], w.H.PendingRowSql(), TourReadySqlTests.Harness.RejectPendingSql);
        await w.AssertBlocked([]);
    }

    [SchemaV11Fact]
    public async Task WithoutReservation_OnlyTheRootCauseIsBlocking_AndRobotAndTelemetryChecksDoNotRun()
    {
        await using var w = await World.Create();
        var result = await w.AssertBlocked(["reservationActive"],
            $"UPDATE dbo.TourRobotReservations SET ReleasedAt = SYSDATETIMEOFFSET(), ReleasedByUserId = '{w.H.StaffId}';");
        foreach (var id in new[] { "robotEligibleForRoute", "robotMapMatchesRoute", "robotNotNeedsInspection", "robotNotHeldByOtherTour",
                     "robotDispatchEnabled", "noOpenIncident", "noUnresolvedCommand", "telemetryFresh", "mapContextMatches",
                     "robotHasPoseOnRouteMap", "executionIdle", "robotLocalized", "motionReady" })
        {
            var check = Assert.Single(result.Checks, c => c.Id == id);
            Assert.False(check.Passed);
            Assert.Contains("reservationActive", check.Detail);
        }
    }

    [SchemaV11Fact]
    public async Task AFailedRouteTestAfterReady_MakesTheRevisionUnschedulable()
    {
        await using var w = await World.Create();
        await w.H.FailRouteTest();
        var result = await w.AssertBlocked(["revisionStillSchedulable"]);
        var detail = Assert.Single(result.Checks, c => c.Id == "revisionStillSchedulable").Detail;
        Assert.Contains("ROUTE_TEST_PASS_REQUIRED", detail);
        // The run that failed is named, since it may have been recorded on another save with the same path.
        Assert.Contains("Lần chạy thử mới nhất của đường đi này không đạt (", detail);
        Assert.Contains("lý do Kẹt ở cửa", detail);
    }

    [SchemaV11Fact]
    public async Task Telemetry_MissingStaleOrWrong_FailsItsOwnCheck()
    {
        await using var w = await World.Create();
        var missingLocalization = await w.AssertTelemetry(["robotLocalized"], localized: null);
        Assert.Equal("Robot chưa báo.", Assert.Single(missingLocalization.Checks, c => c.Id == "robotLocalized").Detail);
        await w.AssertTelemetry(["robotLocalized"], localized: false);
        await w.AssertTelemetry(["motionReady"], motionReady: null);
        await w.AssertTelemetry(["motionReady"], motionReady: false);
        await w.AssertTelemetry(["mapContextMatches"], mapKey: "other-map");
        await w.AssertTelemetry(["mapContextMatches"], frameId: "odom");
        await w.AssertTelemetry(["executionIdle"], status: "NAVIGATING");
        await w.AssertTelemetry([], battery: null);

        // Exactly the limit is still fresh; one millisecond more is stale and the reported values are not judged.
        await w.Report();
        w.Clock.Now = w.Clock.Now!.Value.AddSeconds(2);
        await w.AssertBlocked([]);
        w.Clock.Now = w.Clock.Now!.Value.AddMilliseconds(1);
        var stale = await w.AssertBlocked(["telemetryFresh"]);
        Assert.All(stale.Checks.Where(c => c.Id is "mapContextMatches" or "executionIdle" or "robotLocalized" or "motionReady"),
            c => Assert.Contains("telemetryFresh", c.Detail));
    }

    [SchemaV11Fact]
    public async Task ARobotWithoutAMapPose_IsBlockedWithRobotNoPose_AndAPoseOlderThan30SecondsDoesNotCount()
    {
        // ADR-0100 update: a machine check, not an Operator tick; the only blocker gets its own code and sentence.
        await using var w = await World.Create();
        var checks = await w.AssertTelemetry([TourStartPreflight.RobotHasPoseCheck], pose: false);
        var row = Assert.Single(checks.Checks, c => c.Id == TourStartPreflight.RobotHasPoseCheck);
        Assert.Equal("TELEMETRY", row.Source);
        Assert.Equal(TourStartPreflight.RobotNoPoseMessage, row.Detail);

        await w.Report(pose: false);
        var refused = await w.StartRefused();
        Assert.Equal("ROBOT_NO_POSE", refused.Code);
        Assert.Equal(TourStartPreflight.RobotNoPoseMessage, refused.Message);

        // A pose on another map is not judged: the map row is the root cause.
        await w.AssertTelemetry(["mapContextMatches"], mapKey: "other-map", pose: false);
        await w.Report();
        Assert.Contains((await w.Checks()).Checks, c => c is { Id: TourStartPreflight.RobotHasPoseCheck, Passed: true });
    }

    [SchemaV11Fact]
    public async Task ARobotThatNeverReported_FailsTelemetryFresh()
    {
        await using var w = await World.Create(report: false);
        var result = await w.AssertBlocked(["telemetryFresh"]);
        Assert.Equal("Robot chưa báo telemetry.", Assert.Single(result.Checks, c => c.Id == "telemetryFresh").Detail);
    }

    [SchemaV11Fact]
    public async Task StartWindow_IncludesBothBounds_AndNothingOutside()
    {
        await using var w = await World.Create();
        // ADR-0050: the window opens StartEarlyLimitMinutes (default 10) before the published time.
        foreach (var (offset, passes) in new[]
                 {
                     (TimeSpan.FromMinutes(-10) - TimeSpan.FromMilliseconds(1), false), (TimeSpan.Zero, true),
                     (TimeSpan.FromMinutes(15), true), (TimeSpan.FromMinutes(15) + TimeSpan.FromMilliseconds(1), false)
                 })
        {
            w.Clock.Now = w.H.Start + offset;
            await w.Report();
            await w.AssertBlocked(passes ? [] : ["withinStartWindow"]);
        }
    }

    [SchemaV11Fact]
    public async Task EarlyStart_OpensAtTheEarlyLimit_AndOnlyWarnsAboutViewersNotInTheWaitingRoom()
    {
        await using var w = await World.Create();
        var joined = await w.AddAcceptedViewer("joined");
        var absent = await w.AddAcceptedViewer("absent");
        await w.Join(joined);
        // A session that has ended is not presence.
        await w.Join(absent, ended: true);
        foreach (var offset in new[] { TimeSpan.FromMinutes(-10), TimeSpan.FromMilliseconds(-1) })
        {
            w.Clock.Now = w.H.Start + offset;
            await w.Report();
            var read = await w.Checks();
            Assert.Equal(w.H.Start.AddMinutes(-10), read.OpensAt);
            Assert.True(Assert.Single(read.Checks, c => c.Id == "withinStartWindow").Passed);
            // ADR-0057: a missing viewer is shown, never a root cause.
            Assert.Equal([Transport], read.BlockedBy);
            var viewers = Assert.Single(read.Checks, c => c.Id == TourStartPreflight.AllViewersJoinedCheck);
            Assert.True(viewers.Passed);
            Assert.Contains("2/3", viewers.Detail);
            Assert.Equal([Transport], (await w.StartRefused()).BlockedBy);
        }

        await w.Join(absent);
        await w.Report();
        var full = await w.Checks();
        Assert.Equal([Transport], full.BlockedBy);
        Assert.Contains("3/3", Assert.Single(full.Checks, c => c.Id == TourStartPreflight.AllViewersJoinedCheck).Detail);

        // Before the window only the window is a root cause.
        w.Clock.Now = w.H.Start.AddMinutes(-11);
        await w.Report();
        Assert.Equal(["withinStartWindow", Transport], (await w.StartRefused()).BlockedBy);
    }

    [SchemaV11Fact]
    public async Task AReadyTourWhoseAcceptedRowsLeft_CannotStart()
    {
        await using var w = await World.Create();
        Assert.True(Assert.Single((await w.Checks()).Checks, c => c.Id == TourStartPreflight.HasAcceptedRowsCheck).Passed);

        await w.H.Database.ExecuteAsync("UPDATE dbo.RosterRows SET ParticipationState = 'REMOVED';");
        var read = await w.Checks();
        Assert.Equal([TourStartPreflight.HasAcceptedRowsCheck, Transport], read.BlockedBy);
        var refused = await w.StartRefused();
        Assert.Equal("START_PRECONDITION_FAILED", refused.Code);
        Assert.Equal([TourStartPreflight.HasAcceptedRowsCheck, Transport], refused.BlockedBy);

        // While a row waits for review, that is the root cause; the accepted-row check waits for it.
        await w.H.Database.ExecuteAsync(w.H.PendingRowSql());
        read = await w.Checks();
        Assert.Equal(["noPendingDecisions", Transport], read.BlockedBy);
        Assert.False(Assert.Single(read.Checks, c => c.Id == TourStartPreflight.HasAcceptedRowsCheck).Passed);
    }

    [SchemaV11Fact]
    public async Task FromThePublishedTime_AnAbsentViewerNoLongerHoldsTheTour()
    {
        await using var w = await World.Create();
        await w.AddAcceptedViewer("absent");
        w.Clock.Now = w.H.Start;
        await w.Report();
        var onTime = await w.StartRefused();
        Assert.Equal([Transport], onTime.BlockedBy);
        Assert.True(Assert.Single(onTime.Checks!, c => c.Id == TourStartPreflight.AllViewersJoinedCheck).Passed);
    }

    [SchemaV11Fact]
    public async Task EarlyStart_StillRefusesAnUnsafeRobot()
    {
        await using var w = await World.Create();
        await w.H.Database.ExecuteAsync("UPDATE dbo.Robots SET IsDispatchEnabled = 0;");
        w.Clock.Now = w.H.Start.AddMinutes(-5);
        await w.Report();
        Assert.Equal(["robotDispatchEnabled", Transport], (await w.Checks()).BlockedBy);
    }

    [SchemaV11Fact]
    public async Task OperatorConsoleWithoutSource_OrDisconnected_Fails()
    {
        await using var w = await World.Create();
        w.Console.Connected = null;
        var result = await w.AssertBlocked(["operatorConsoleConnected"]);
        Assert.Equal("CONSOLE", Assert.Single(result.Checks, c => c.Id == "operatorConsoleConnected").Source);
        w.Console.Connected = false;
        await w.AssertBlocked(["operatorConsoleConnected"]);
    }

    [SchemaV11Fact]
    public async Task EachMissingOrFalseConfirmation_FailsItsOwnCheck()
    {
        await using var w = await World.Create();
        var all = new TourStartConfirmation(true, true, true, true);
        foreach (var (id, confirmation) in new (string, TourStartConfirmation?)[]
                 {
                     ("robotPlaced", all with { RobotPlaced = null }), ("robotPlaced", all with { RobotPlaced = false }),
                     ("areaClear", all with { AreaClear = null }), ("areaClear", all with { AreaClear = false }),
                     ("attendantPresent", all with { AttendantPresent = null }), ("attendantPresent", all with { AttendantPresent = false }),
                     ("previewChecked", all with { PreviewChecked = null }), ("previewChecked", all with { PreviewChecked = false })
                 })
        {
            var refused = await w.StartRefused(confirmation);
            Assert.Equal("START_PRECONDITION_FAILED", refused.Code);
            Assert.Equal([id, Transport], refused.BlockedBy);
        }
        var none = await w.StartRefused(null, omitConfirmation: true);
        Assert.Equal(["robotPlaced", "areaClear", "attendantPresent", "previewChecked", Transport], none.BlockedBy);
    }

    [SchemaV11Fact]
    public async Task OnlyTheOperatorMayStart_OtherStaffSeeCallerIsOperatorFalse()
    {
        await using var w = await World.Create();
        var checks = await w.H.Send(new GetTourStartChecksQuery(w.H.TourId, w.H.StaffId));
        Assert.False(Assert.Single(checks.Checks, c => c.Id == "callerIsOperator").Passed);
        Assert.Equal(["callerIsOperator", Transport], checks.BlockedBy);
        // Independent: every other check still runs and reads exactly as the Operator sees it.
        var own = await w.Checks();
        Assert.Equal(own.Checks.Where(c => c.Id != "callerIsOperator").Select(c => (c.Id, c.Passed, c.Source)),
            checks.Checks.Where(c => c.Id != "callerIsOperator").Select(c => (c.Id, c.Passed, c.Source)));

        var before = await w.State();
        var version = await w.H.Version();
        await Assert.ThrowsAsync<ForbiddenException>(() => w.H.Send(new StartTourCommand(w.H.TourId, w.H.StaffId,
            new(Guid.NewGuid(), version, new(true, true, true, true)))));
        Assert.Equal("STALE_VERSION", (await Assert.ThrowsAsync<ConflictException>(() => w.H.Send(new StartTourCommand(w.H.TourId,
            w.H.OperatorId, new(Guid.NewGuid(), Convert.ToBase64String(new byte[8]), new(true, true, true, true)))))).Code);
        Assert.Equal(before, await w.State());
    }

    [SchemaV11Fact]
    public async Task ConcurrentStarts_AreAllRefused_AndNothingIsWritten()
    {
        await using var w = await World.Create();
        var before = await w.State();
        var version = await w.H.Version();
        var errors = await Task.WhenAll(Enumerable.Range(0, 6).Select(async _ =>
        {
            try
            {
                await w.H.Send(new StartTourCommand(w.H.TourId, w.H.OperatorId, new(Guid.NewGuid(), version, new(true, true, true, true))));
                return null;
            }
            catch (Exception error) { return error; }
        }));
        Assert.All(errors, error => Assert.IsType<ConflictException>(error));
        Assert.Contains(errors, error => ((ConflictException)error!).Code == "COMMAND_TRANSPORT_DISABLED");
        Assert.Equal(before, await w.State());
    }

    private static int Order(string source) => Array.IndexOf(["DB", "TELEMETRY", "CONSOLE", "CONFIG"], source);

    internal sealed class MutableClock : TimeProvider
    {
        public DateTimeOffset? Now { get; set; }
        public override DateTimeOffset GetUtcNow() => Now ?? base.GetUtcNow();
    }

    internal sealed class FakeConsole : IOperatorConsolePresence
    {
        public bool? Connected { get; set; } = true;
        public bool? IsConnected(Guid userId) => Connected;
    }

    /// <summary>A READY Tour in its start window, with a dispatch-enabled robot on the route's map reporting idle.</summary>
    internal sealed class World(TourReadySqlTests.Harness harness, MutableClock clock, FakeConsole console) : IAsyncDisposable
    {
        private long seq;
        private long tick;

        public Guid Stream { get; private set; } = Guid.NewGuid();
        public TourReadySqlTests.Harness H => harness;
        public MutableClock Clock => clock;
        public FakeConsole Console => console;
        public Guid OtherTourId { get; private set; }
        // ADR-0066 round 5: a PASS counts only after the current assignment, so the fixture's check stays after it.
        public string AssignMapSql => $"""
            UPDATE robot SET AssignedMapVersionId = map.Id, AssignedAreaKey = map.AreaKey,
                MapAssignedAt = COALESCE(DATEADD(SECOND, -1, (SELECT MIN(c.CheckedAt) FROM dbo.MapDeploymentChecks c WHERE c.RobotId = robot.Id)),
                    SYSDATETIMEOFFSET()),
                MapAssignedByUserId = '{harness.TechnicalId}'
            FROM dbo.Robots robot CROSS JOIN dbo.RouteRevisions revision JOIN dbo.MapVersions map ON map.Id = revision.MapVersionId
            WHERE revision.Id = '{harness.Route.RevisionId}';
            """;
        private string mapKey = null!;
        private string frameId = null!;

        public static async Task<World> Create(bool report = true, bool enabled = false, bool twoStopsToEndPose = false, Action<IServiceCollection>? configure = null)
        {
            var clock = new MutableClock();
            var console = new FakeConsole();
            var harness = await TourReadySqlTests.Harness.Create(services =>
            {
                services.AddSingleton<TimeProvider>(clock);
                services.AddSingleton<IOperatorConsolePresence>(console);
                services.AddSingleton(new FleetCommandSettings(enabled));
                configure?.Invoke(services);
            }, twoStopsToEndPose);
            var world = new World(harness, clock, console);
            // Created now, before the clock moves to the start: Tour create requires its lead time.
            world.OtherTourId = await harness.CreateTour(harness.Start.AddDays(1));
            // READY needs an accepted row (NO_ACCEPTED_ROWS); this viewer is already in the waiting room, so an early Start is not held by it.
            await world.Join(await world.AddAcceptedViewer("base"));
            await harness.AddAcceptedRow(world.OtherTourId);
            await harness.Ready(new(Guid.NewGuid(), await harness.Version()));
            await harness.Database.ExecuteAsync(world.AssignMapSql + " UPDATE dbo.Robots SET IsDispatchEnabled = 1;");
            await using (var db = harness.Context())
            {
                var mapId = await db.RouteRevisions.AsNoTracking().Where(r => r.Id == harness.Route.RevisionId).Select(r => r.MapVersionId).SingleAsync();
                var map = await db.MapVersions.AsNoTracking().Where(m => m.Id == mapId).Select(m => new { m.MapKey, m.FrameId }).SingleAsync();
                (world.mapKey, world.frameId) = (map.MapKey, map.FrameId);
            }
            clock.Now = harness.Start.AddMinutes(1);
            if (report) await world.Report();
            return world;
        }

        public Task Report(bool? localized = true, bool? motionReady = true, string? mapKey = null, string? frameId = null,
            string status = "IDLE", double? battery = 80, bool pose = true)
        {
            var now = clock.GetUtcNow();
            seq++;
            tick++;
            var report = new FleetTelemetryReport(TourReadySqlTests.Robot, Stream, seq, DateTimeOffset.UnixEpoch.AddSeconds(tick),
                mapKey ?? this.mapKey, frameId ?? this.frameId, pose ? new FleetPose(1.0, 1.0, 0.0, now) : null, status, null,
                localized, motionReady, null, battery);
            return harness.Service<IFleetTelemetryStore>().ApplyAsync(new(new(TourReadySqlTests.Robot, "PHYSICAL", null, false,
                this.mapKey, this.frameId), report, now), CancellationToken.None);
        }

        /// <summary>The bridge restarted: telemetry continues on a new stream.</summary>
        public Task RestartBridge()
        {
            Stream = Guid.NewGuid();
            seq = 0;
            return Report();
        }

        public Task<TourStartChecks> Checks() => harness.Send(new GetTourStartChecksQuery(harness.TourId, harness.OperatorId));

        /// <summary>An accepted viewing row with an invitation of its own; returns the invitation.</summary>
        public async Task<Guid> AddAcceptedViewer(string name)
        {
            var representative = await harness.Database.InsertUserAsync(true, username: $"rep.{name}", roles: ["SCHOOL_REPRESENTATIVE"]);
            var at = harness.Start.AddDays(-1);
            var registration = new GroupRegistration { Id = Guid.NewGuid(), TourId = harness.TourId, RepresentativeUserId = representative.Id,
                SchoolName = "THPT Thử", GroupName = name, ContactName = "Liên hệ", ContactEmail = "contact@example.test",
                State = RegistrationStates.Submitted, SubmittedAt = at, CreatedAt = at };
            var row = new RosterRow { Id = Guid.NewGuid(), RegistrationId = registration.Id, RowNumber = 1, RowType = "INDIVIDUAL", DisplayName = name,
                Email = $"{name}@example.test", ParticipationState = "ACCEPTED", IsActive = true, CreatedAt = at };
            var invitation = new Invitation { Id = Guid.NewGuid(), RosterRowId = row.Id, AccessCodeHash = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32),
                AccessCodeProtected = [1], AccessVersion = 1, CodeIssuedAt = at, ExpiresAt = harness.Start.AddDays(1), CreatedAt = at };
            await using var db = harness.Context();
            db.AddRange(registration, row, invitation);
            await db.SaveChangesAsync();
            return invitation.Id;
        }

        public async Task Join(Guid invitation, bool ended = false)
        {
            await using var db = harness.Context();
            db.Add(new BrowserSession { Id = Guid.NewGuid(), InvitationId = invitation, SessionTokenHash = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32),
                CreatedAt = harness.Start.AddMinutes(-30), ExpiresAt = harness.Start.AddHours(1), EndedAt = ended ? harness.Start.AddMinutes(-20) : null,
                EndReason = ended ? "LEFT" : null });
            await db.SaveChangesAsync();
        }

        public async Task<ConflictException> StartRefused(TourStartConfirmation? confirmation = null, bool omitConfirmation = false) =>
            await Assert.ThrowsAsync<ConflictException>(async () => await harness.Send(new StartTourCommand(harness.TourId, harness.OperatorId,
                new(Guid.NewGuid(), await harness.Version(), omitConfirmation ? null : confirmation ?? new(true, true, true, true)))));

        /// <summary>
        /// Reports telemetry with one value changed, expects exactly these root causes (plus the transport) from the
        /// read and from Start, then reports the passing values again.
        /// </summary>
        public async Task<TourStartChecks> AssertTelemetry(string[] ids, bool? localized = true, bool? motionReady = true, string? mapKey = null,
            string? frameId = null, string status = "IDLE", double? battery = 80, bool pose = true)
        {
            await Report(localized, motionReady, mapKey, frameId, status, battery, pose);
            var checks = await AssertBlocked(ids);
            await Report();
            return checks;
        }

        /// <summary>
        /// Applies <paramref name="breakSql"/>, expects exactly these root causes (plus the transport) from the read and
        /// from Start, checks nothing was written, then restores.
        /// </summary>
        public async Task<TourStartChecks> AssertBlocked(string[] ids, string? breakSql = null, string? restoreSql = null)
        {
            if (breakSql is not null) await harness.Database.ExecuteAsync(breakSql);
            string[] expected = [.. ids, Transport];
            var checks = await Checks();
            Assert.False(checks.CanStart);
            Assert.Equal(expected, checks.BlockedBy);
            Assert.All(checks.Checks.Where(c => expected.Contains(c.Id)), c => Assert.False(c.Passed));
            Assert.All(checks.Checks, c => Assert.False(string.IsNullOrWhiteSpace(c.Detail)));

            var before = await State();
            var refused = await StartRefused();
            Assert.Equal(ids.Length == 0 ? "COMMAND_TRANSPORT_DISABLED"
                : ids is [TourStartPreflight.RobotHasPoseCheck] ? TourStartPreflight.RobotNoPoseCode : "START_PRECONDITION_FAILED", refused.Code);
            Assert.Equal(expected, refused.BlockedBy);
            Assert.Equal(before, await State());
            if (restoreSql is not null) await harness.Database.ExecuteAsync(restoreSql);
            return checks;
        }

        /// <summary>Everything Start must never write in M2.1.</summary>
        public async Task<string> State()
        {
            await using var db = harness.Context();
            var tours = await db.Tours.AsNoTracking().OrderBy(t => t.Id)
                .Select(t => new { t.Id, t.State, t.StartedAt, t.AssignedRobotId, t.CurrentLegId, t.RowVersion }).ToArrayAsync();
            var robots = await db.Robots.AsNoTracking().Select(r => new { r.CurrentTourId, r.LastAssignedAt, r.RowVersion }).ToArrayAsync();
            var events = await db.TourEvents.CountAsync();
            var audits = await db.AuditLogs.CountAsync();
            return string.Join('|', tours.Select(t => $"{t.Id}:{t.State}:{t.StartedAt}:{t.AssignedRobotId}:{t.CurrentLegId}:{Convert.ToBase64String(t.RowVersion)}"))
                + "#" + string.Join('|', robots.Select(r => $"{r.CurrentTourId}:{r.LastAssignedAt}:{Convert.ToBase64String(r.RowVersion)}"))
                + $"#{events}#{audits}";
        }

        public ValueTask DisposeAsync() => harness.DisposeAsync();
    }
}
