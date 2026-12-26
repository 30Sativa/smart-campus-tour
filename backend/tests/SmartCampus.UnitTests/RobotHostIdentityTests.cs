using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;
using SmartCampus.Application.Features.RobotDiagnostics.Models;
using SmartCampus.Application.Features.RobotDiagnostics.Queries.GetRobotDiagnostics;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class RobotHostIdentityTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 9, 8, 0, 0, TimeSpan.Zero);
    private static readonly byte[] FakeHash = Enumerable.Repeat((byte)0xAB, 32).ToArray();
    private static readonly FleetSyncSettings Settings = new(
        TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5),
        TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5));

    [Fact]
    public void Normalize_TrimsLowercasesHostId_AndSafelyIgnoresInvalidValues()
    {
        var valid = NormalizedRobotHostIdentity.Normalize("  A1B2C3D4E5F60708  ", "  mini-pc-01.local  ");
        Assert.True(valid.HasAny);
        Assert.Equal("a1b2c3d4e5f60708", valid.HostId);
        Assert.Equal("mini-pc-01.local", valid.Hostname);

        var blank = NormalizedRobotHostIdentity.Normalize("   ", "\t\n");
        Assert.False(blank.HasAny);
        Assert.Null(blank.HostId);
        Assert.Null(blank.Hostname);

        var tooLong = NormalizedRobotHostIdentity.Normalize(new string('a', 33), new string('h', 129));
        Assert.False(tooLong.HasAny);
        Assert.Null(tooLong.HostId);
        Assert.Null(tooLong.Hostname);

        var controlChars = NormalizedRobotHostIdentity.Normalize("abc\0def", "host\nname");
        Assert.False(controlChars.HasAny);

        var maxBoundary = NormalizedRobotHostIdentity.Normalize(new string('F', 32), new string('h', 128));
        Assert.True(maxBoundary.HasAny);
        Assert.Equal(new string('f', 32), maxBoundary.HostId);
        Assert.Equal(new string('h', 128), maxBoundary.Hostname);
    }

    [Fact]
    public void RobotDiagnosticsReport_JsonDeserialization_SupportsOptionalHostFieldsAndBackwardCompatibility()
    {
        var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web);

        var diagLegacyJson = """
            {
              "robotId": "amr_01",
              "reportedAt": "2026-12-09T08:00:00Z"
            }
            """;
        var diagLegacy = JsonSerializer.Deserialize<RobotDiagnosticsReport>(diagLegacyJson, jsonOpts)!;
        Assert.Null(diagLegacy.HostId);
        Assert.Null(diagLegacy.Hostname);

        var diagWithHostJson = """
            {
              "robotId": "amr_01",
              "reportedAt": "2026-12-09T08:00:00Z",
              "hostId": "DEADbeef12345678",
              "hostname": "amr-minipc-01"
            }
            """;
        var diagWithHost = JsonSerializer.Deserialize<RobotDiagnosticsReport>(diagWithHostJson, jsonOpts)!;
        Assert.Equal("DEADbeef12345678", diagWithHost.HostId);
        Assert.Equal("amr-minipc-01", diagWithHost.Hostname);
    }

    [Fact]
    public async Task HostIdentityLifecycle_SyncThenMoveViaDiagnosticsThenSwitchBack_TracksAndAuditsWithoutBlocking()
    {
        var clock = new MutableClock(T0);
        var robotA = MakeRobot("amr_01", "Robot Alpha");
        var robotB = MakeRobot("amr_02", "Robot Beta");
        var repo = new InMemoryHostAndRobotRepository([robotA, robotB]);
        var tracker = new FleetRobotHostTracker(repo);
        var telemetryStore = new InMemoryTelemetryStore();
        var diagStore = new InMemoryDiagnosticsStore();

        var syncHandler = new SyncFleetTelemetryHandler(
            telemetryStore, new NoopConfirmationStore(), clock,
            NullLogger<SyncFleetTelemetryHandler>.Instance, tracker);
        var diagHandler = new IngestRobotDiagnosticsHandler(
            diagStore, clock, tracker, NullLogger<IngestRobotDiagnosticsHandler>.Instance);
        var listHandler = new ListPhysicalRobotsQueryHandler(repo, telemetryStore, Settings, clock);
        var detailHandler = new GetRobotDiagnosticsQueryHandler(repo, telemetryStore, diagStore, Settings, clock);

        // 1. Robot A reports (hostId, hostname) via Fleet Sync
        var syncA = await syncHandler.Handle(
            new SyncFleetTelemetry(
                Identity("amr_01", "Robot Alpha"),
                TelemetryReport("amr_01", clock.GetUtcNow(), hostId: "  AA11BB22CC33DD44  ", hostname: "  nuc-lab-01  "),
                FakeHash, IsConnectionConfirmedForCredential: true),
            CancellationToken.None);
        Assert.False(syncA.Duplicate);

        var list1 = await listHandler.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None);
        var statusA1 = Assert.Single(list1, r => r.RobotCode == "amr_01");
        Assert.Equal("aa11bb22cc33dd44", statusA1.LastHostId);
        Assert.Equal("nuc-lab-01", statusA1.LastHostname);
        Assert.Equal(T0, statusA1.HostSeenAt);
        Assert.Null(statusA1.HostMovedToRobotId);
        Assert.Null(statusA1.HostMovedToRobotCode);
        Assert.Null(statusA1.HostMovedAt);

        var audit1 = Assert.Single(repo.AuditLogs);
        Assert.Equal(IFleetRobotHostTracker.HostChangedAuditAction, audit1.Action);
        Assert.Equal(robotA.Id, audit1.RobotId);
        Assert.Equal("Robot", audit1.EntityType);
        Assert.Equal(robotA.Id.ToString("D"), audit1.EntityId);
        Assert.Null(audit1.ActorUserId);

        // 2. Same hostId appears on Robot B via Diagnostics -> B gets host, A is marked moved to B
        var t1 = T0.AddMinutes(5);
        clock.Now = t1;
        var diagB = await diagHandler.Handle(
            new IngestRobotDiagnostics(
                Identity("amr_02", "Robot Beta"),
                new RobotDiagnosticsReport("amr_02", t1, null, null, null, "aa11bb22cc33dd44", "nuc-lab-01")),
            CancellationToken.None);
        Assert.True(diagB.Accepted);

        var list2 = await listHandler.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None);
        var statusA2 = Assert.Single(list2, r => r.RobotCode == "amr_01");
        var statusB2 = Assert.Single(list2, r => r.RobotCode == "amr_02");

        Assert.Equal("aa11bb22cc33dd44", statusB2.LastHostId);
        Assert.Equal("nuc-lab-01", statusB2.LastHostname);
        Assert.Equal(t1, statusB2.HostSeenAt);
        Assert.Null(statusB2.HostMovedToRobotId);
        Assert.Null(statusB2.HostMovedAt);

        Assert.Equal("aa11bb22cc33dd44", statusA2.LastHostId);
        Assert.Equal(T0, statusA2.HostSeenAt);
        Assert.Equal(robotB.Id, statusA2.HostMovedToRobotId);
        Assert.Equal("amr_02", statusA2.HostMovedToRobotCode);
        Assert.Equal("Robot Beta", statusA2.HostMovedToRobotDisplayName);
        Assert.Equal(t1, statusA2.HostMovedAt);

        // Diagnostics detail also exposes the host identity and moved status
        var detailA = await detailHandler.Handle(new GetRobotDiagnosticsQuery("amr_01"), CancellationToken.None);
        Assert.Equal("aa11bb22cc33dd44", detailA.LastHostId);
        Assert.Equal(robotB.Id, detailA.HostMovedToRobotId);
        Assert.Equal("amr_02", detailA.HostMovedToRobotCode);
        Assert.Equal("Robot Beta", detailA.HostMovedToRobotDisplayName);
        Assert.Equal(t1, detailA.HostMovedAt);

        // Audits: 1 from step 1 (A), +2 from step 2 (B got host, A moved to B) = 3 total
        Assert.Equal(3, repo.AuditLogs.Count);
        Assert.Contains(repo.AuditLogs.Skip(1), a => a.Action == "ROBOT_HOST_CHANGED" && a.RobotId == robotB.Id);
        Assert.Contains(repo.AuditLogs.Skip(1), a => a.Action == "ROBOT_HOST_CHANGED" && a.RobotId == robotA.Id);

        // 3. Repeated Diagnostics report on Robot B with same hostId -> updates B's HostSeenAt, does NOT re-bump A or write duplicate audits
        var t2 = T0.AddMinutes(6);
        clock.Now = t2;
        await diagHandler.Handle(
            new IngestRobotDiagnostics(
                Identity("amr_02", "Robot Beta"),
                new RobotDiagnosticsReport("amr_02", t2, null, null, null, "aa11bb22cc33dd44", "nuc-lab-01-renamed")),
            CancellationToken.None);

        Assert.Equal(3, repo.AuditLogs.Count);
        Assert.Equal(t2, robotB.HostSeenAt);
        Assert.Equal("nuc-lab-01-renamed", robotB.LastHostname);
        Assert.Equal(t1, robotA.HostMovedAt);

        // 4. Switching back: same hostId appears on Robot A again via Fleet Sync -> A clears moved flag, B marked moved to A
        var t3 = T0.AddMinutes(10);
        clock.Now = t3;
        var syncABack = await syncHandler.Handle(
            new SyncFleetTelemetry(
                Identity("amr_01", "Robot Alpha"),
                TelemetryReport("amr_01", t3, seq: 2, hostId: "aa11bb22cc33dd44", hostname: "nuc-lab-01-renamed"),
                FakeHash, IsConnectionConfirmedForCredential: true),
            CancellationToken.None);
        Assert.False(syncABack.Duplicate);

        var list3 = await listHandler.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None);
        var statusA3 = Assert.Single(list3, r => r.RobotCode == "amr_01");
        var statusB3 = Assert.Single(list3, r => r.RobotCode == "amr_02");

        Assert.Equal("aa11bb22cc33dd44", statusA3.LastHostId);
        Assert.Equal("nuc-lab-01-renamed", statusA3.LastHostname);
        Assert.Equal(t3, statusA3.HostSeenAt);
        Assert.Null(statusA3.HostMovedToRobotId);
        Assert.Null(statusA3.HostMovedToRobotCode);
        Assert.Null(statusA3.HostMovedAt);

        Assert.Equal(robotA.Id, statusB3.HostMovedToRobotId);
        Assert.Equal("amr_01", statusB3.HostMovedToRobotCode);
        Assert.Equal("Robot Alpha", statusB3.HostMovedToRobotDisplayName);
        Assert.Equal(t3, statusB3.HostMovedAt);

        // 2 new audits: A reclaimed host + B moved to A = 5 total
        Assert.Equal(5, repo.AuditLogs.Count);
        Assert.Contains(repo.AuditLogs.Skip(3), a => a.Action == "ROBOT_HOST_CHANGED" && a.RobotId == robotA.Id);
        Assert.Contains(repo.AuditLogs.Skip(3), a => a.Action == "ROBOT_HOST_CHANGED" && a.RobotId == robotB.Id);
    }

    [Fact]
    public async Task EndpointsWithoutHostFields_RemainBackwardCompatible_AndPerformZeroHostRepositoryCalls()
    {
        var clock = new MutableClock(T0);
        var robotA = MakeRobot("amr_01", "Robot Alpha");
        var repo = new InMemoryHostAndRobotRepository([robotA]);
        var tracker = new FleetRobotHostTracker(repo);
        var syncHandler = new SyncFleetTelemetryHandler(
            new InMemoryTelemetryStore(), new NoopConfirmationStore(), clock,
            NullLogger<SyncFleetTelemetryHandler>.Instance, tracker);
        var diagHandler = new IngestRobotDiagnosticsHandler(
            new InMemoryDiagnosticsStore(), clock, tracker, NullLogger<IngestRobotDiagnosticsHandler>.Instance);

        await syncHandler.Handle(
            new SyncFleetTelemetry(Identity("amr_01"), TelemetryReport("amr_01", T0), FakeHash, true),
            CancellationToken.None);
        await syncHandler.Handle(
            new SyncFleetTelemetry(Identity("amr_01"), TelemetryReport("amr_01", T0.AddSeconds(1), seq: 2, hostId: "   ", hostname: new string('x', 200)), FakeHash, true),
            CancellationToken.None);
        await diagHandler.Handle(
            new IngestRobotDiagnostics(Identity("amr_01"), new RobotDiagnosticsReport("amr_01", T0, null, null, null)),
            CancellationToken.None);

        Assert.Equal(0, repo.RecordCalls);
        Assert.Null(robotA.LastHostId);
        Assert.Null(robotA.LastHostname);
        Assert.Empty(repo.AuditLogs);
    }

    [Fact]
    public async Task SyncWithWrongOrUnassignedMap_StillTracksHostIdentity_WhilePreservingMapError()
    {
        var clock = new MutableClock(T0);
        var robotA = MakeRobot("amr_01", "Robot Alpha");
        robotA.LastHostId = "1234567890abcdef";
        robotA.HostSeenAt = T0.AddMinutes(-1);
        var robotB = MakeRobot("amr_02", "Robot Beta");
        var repo = new InMemoryHostAndRobotRepository([robotA, robotB]);
        var tracker = new FleetRobotHostTracker(repo);
        var syncHandler = new SyncFleetTelemetryHandler(
            new InMemoryTelemetryStore(), new NoopConfirmationStore(), clock,
            NullLogger<SyncFleetTelemetryHandler>.Instance, tracker);

        // Robot B has no assigned map -> 503 MAP_CONTEXT_UNCONFIGURED, but host identity is still tracked
        await Assert.ThrowsAsync<ServiceUnavailableException>(() => syncHandler.Handle(
            new SyncFleetTelemetry(
                new FleetRobotIdentity("amr_02", "PHYSICAL", "Robot Beta", false, AssignedMapKey: null, AssignedFrameId: null),
                TelemetryReport("amr_02", T0, hostId: "1234567890abcdef", hostname: "nuc-02"),
                FakeHash, true),
            CancellationToken.None));

        Assert.Equal("1234567890abcdef", robotB.LastHostId);
        Assert.Equal(robotB.Id, robotA.HostMovedToRobotId);

        // Robot A reports with wrong map -> 409 MAP_CONTEXT_MISMATCH, and host identity switches back
        clock.Now = T0.AddMinutes(1);
        await Assert.ThrowsAsync<ConflictException>(() => syncHandler.Handle(
            new SyncFleetTelemetry(
                Identity("amr_01", "Robot Alpha"),
                TelemetryReport("amr_01", clock.Now, mapKey: "wrong-map", hostId: "1234567890abcdef", hostname: "nuc-02"),
                FakeHash, true),
            CancellationToken.None));

        Assert.Null(robotA.HostMovedToRobotId);
        Assert.Equal(robotA.Id, robotB.HostMovedToRobotId);
    }

    [Fact]
    public async Task HostPersistenceFailure_DoesNotFailTelemetryOrDiagnosticsAcceptance()
    {
        var clock = new MutableClock(T0);
        var failingTracker = new ThrowingHostTracker();
        var syncHandler = new SyncFleetTelemetryHandler(
            new InMemoryTelemetryStore(), new NoopConfirmationStore(), clock,
            NullLogger<SyncFleetTelemetryHandler>.Instance, failingTracker);
        var diagHandler = new IngestRobotDiagnosticsHandler(
            new InMemoryDiagnosticsStore(), clock, failingTracker, NullLogger<IngestRobotDiagnosticsHandler>.Instance);

        var sync = await syncHandler.Handle(
            new SyncFleetTelemetry(Identity("amr_01"), TelemetryReport("amr_01", T0, hostId: "abcd1234", hostname: "nuc"), FakeHash, true),
            CancellationToken.None);
        var diag = await diagHandler.Handle(
            new IngestRobotDiagnostics(Identity("amr_01"), new RobotDiagnosticsReport("amr_01", T0, null, null, null, "abcd1234", "nuc")),
            CancellationToken.None);

        Assert.False(sync.Duplicate);
        Assert.True(diag.Accepted);
    }

    [Fact]
    public async Task SteadyStateUnchangedHostReport_ProducesNoWrites_ToPreserveRobotRowVersion()
    {
        var clock = new MutableClock(T0);
        var robotA = MakeRobot("amr_01", "Robot Alpha");
        var repo = new InMemoryHostAndRobotRepository([robotA]);
        var tracker = new FleetRobotHostTracker(repo);
        var syncHandler = new SyncFleetTelemetryHandler(
            new InMemoryTelemetryStore(), new NoopConfirmationStore(), clock,
            NullLogger<SyncFleetTelemetryHandler>.Instance, tracker);

        await syncHandler.Handle(
            new SyncFleetTelemetry(Identity("amr_01"), TelemetryReport("amr_01", T0, seq: 1, hostId: "abcd1234", hostname: "nuc-01"), FakeHash, true),
            CancellationToken.None);
        Assert.Equal(1, repo.WriteCalls);
        Assert.Equal(T0, robotA.HostSeenAt);

        clock.Now = T0.AddSeconds(1);
        await syncHandler.Handle(
            new SyncFleetTelemetry(Identity("amr_01"), TelemetryReport("amr_01", clock.Now, seq: 2, hostId: "ABCD1234", hostname: "nuc-01"), FakeHash, true),
            CancellationToken.None);

        // Steady-state tick must not write dbo.Robots (which would bump Robot.RowVersion on every 1Hz sync)
        Assert.Equal(1, repo.WriteCalls);
        Assert.Equal(T0, robotA.HostSeenAt);
        Assert.Single(repo.AuditLogs);
    }

    [Fact]
    public void Planner_HostnameOnlyDoesNotClearMovedFlag_AndNewHostWithoutHostnameClearsStaleHostname()
    {
        var robotA = MakeRobot("amr_01", "Robot Alpha");
        var robotB = MakeRobot("amr_02", "Robot Beta");
        robotA.LastHostId = "host-1";
        robotA.LastHostname = "minipc-old";
        robotA.HostSeenAt = T0;
        robotA.HostMovedToRobotId = robotB.Id;
        robotA.HostMovedAt = T0.AddMinutes(1);

        var hostnameOnlyPlan = RobotHostChangePlanner.Plan(
            robotA, [], NormalizedRobotHostIdentity.Normalize(null, "minipc-partial"), T0.AddMinutes(2),
            IFleetRobotHostTracker.SourceDiagnostics);
        Assert.NotNull(hostnameOnlyPlan.ReportingRobot);
        Assert.False(hostnameOnlyPlan.ReportingRobot!.ClearHostMoved);
        Assert.Equal("host-1", hostnameOnlyPlan.ReportingRobot.LastHostId);
        Assert.Equal("minipc-partial", hostnameOnlyPlan.ReportingRobot.LastHostname);
        Assert.Empty(hostnameOnlyPlan.AuditLogs);

        var newHostNoHostnamePlan = RobotHostChangePlanner.Plan(
            robotA, [], NormalizedRobotHostIdentity.Normalize("host-2", null), T0.AddMinutes(3),
            IFleetRobotHostTracker.SourceFleetSync);
        Assert.NotNull(newHostNoHostnamePlan.ReportingRobot);
        Assert.True(newHostNoHostnamePlan.ReportingRobot!.ClearHostMoved);
        Assert.Equal("host-2", newHostNoHostnamePlan.ReportingRobot.LastHostId);
        Assert.Null(newHostNoHostnamePlan.ReportingRobot.LastHostname);
        Assert.Single(newHostNoHostnamePlan.AuditLogs);
    }

    [Fact]
    public async Task BridgeVersion_IsRecordedFromAcceptedAndRefusedReports_AndAMalformedOneIsIgnored()
    {
        var clock = new MutableClock(T0);
        var recorder = new RecordingBridgeVersions();
        var handler = new SyncFleetTelemetryHandler(new InMemoryTelemetryStore(), new NoopConfirmationStore(), clock,
            NullLogger<SyncFleetTelemetryHandler>.Instance, bridgeVersions: recorder);

        await handler.Handle(new SyncFleetTelemetry(Identity("amr_01"),
            TelemetryReport("amr_01", T0) with { BridgeCommit = " 84ADBFEDDE ", BridgeBuild = 754 }, FakeHash, true), CancellationToken.None);
        // Refused (map mismatch): an outdated bridge that cannot sync still shows which runtime it is.
        await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(new SyncFleetTelemetry(Identity("amr_01"),
            TelemetryReport("amr_01", T0.AddSeconds(1), seq: 2, mapKey: "other") with { BridgeCommit = "0ed399f0aa", BridgeBuild = -3 },
            FakeHash, true), CancellationToken.None));
        // Malformed commit: ignored, telemetry still accepted; no commit at all: nothing recorded.
        var accepted = await handler.Handle(new SyncFleetTelemetry(Identity("amr_01"),
            TelemetryReport("amr_01", T0.AddSeconds(2), seq: 3) with { BridgeCommit = "dev", BridgeBuild = 1 }, FakeHash, true), CancellationToken.None);
        await handler.Handle(new SyncFleetTelemetry(Identity("amr_01"), TelemetryReport("amr_01", T0.AddSeconds(3), seq: 4), FakeHash, true),
            CancellationToken.None);

        Assert.False(accepted.Duplicate);
        Assert.Equal([("amr_01", "84adbfedde", (int?)754), ("amr_01", "0ed399f0aa", null)], recorder.Calls);
    }

    [Theory]
    [InlineData(null, null, null, BridgeVersionStatuses.Unreported)]
    [InlineData(null, null, 910, BridgeVersionStatuses.Unreported)]
    [InlineData("84adbfedde", 754, null, BridgeVersionStatuses.Current)]
    [InlineData("84adbfedde", 754, 910, BridgeVersionStatuses.Outdated)]
    [InlineData("0be05d3a12", 910, 910, BridgeVersionStatuses.Current)]
    [InlineData("0ed399f0aa", 1076, 910, BridgeVersionStatuses.Current)]
    [InlineData("abcdef0123", null, 910, BridgeVersionStatuses.Unverifiable)]
    public void BridgeVersion_IsOutdatedOnlyWhenItsBuildIsBelowTheMinimum(string? commit, int? build, int? minimum, string expected)
    {
        var robot = MakeRobot("amr_01", "Robot Alpha");
        (robot.BridgeCommit, robot.BridgeBuild, robot.BridgeSeenAt) = (commit, build, commit is null ? null : T0);
        var settings = new BridgeVersionSettings(minimum is null ? null : "0be05d3a", minimum);

        var view = BridgeVersion.View(robot, settings);

        Assert.Equal((expected, commit, build, settings.MinBridgeCommit, minimum), (view.Status, view.Commit, view.Build, view.RequiredCommit, view.RequiredBuild));
    }

    [Fact]
    public void BridgeVersionSettings_RefuseAMinimumThatCannotBeCompared()
    {
        Assert.Throws<InvalidOperationException>(() => new BridgeVersionSettings("0be05d3a", null));
        Assert.Throws<InvalidOperationException>(() => new BridgeVersionSettings("main", 910));
        Assert.Throws<InvalidOperationException>(() => new BridgeVersionSettings(null, -1));
        Assert.Equal("0be05d3a", new BridgeVersionSettings(" 0BE05D3A ", 910).MinBridgeCommit);
        Assert.Equal(910, new BridgeVersionSettings(null, 910).MinBridgeBuild);
    }

    private sealed class RecordingBridgeVersions : IRobotBridgeVersionRecorder
    {
        public List<(string, string, int?)> Calls { get; } = [];

        public Task RecordAsync(string robotCode, string commit, int? build, DateTimeOffset seenAt, CancellationToken cancellationToken)
        {
            Calls.Add((robotCode, commit, build));
            return Task.CompletedTask;
        }
    }

    private static Robot MakeRobot(string code, string displayName) => new()
    {
        Id = Guid.NewGuid(),
        RobotCode = code,
        SourceType = "PHYSICAL",
        DisplayName = displayName,
        FirstAcceptedSyncAt = T0.AddDays(-1),
        RowVersion = [1, 2, 3, 4, 5, 6, 7, 8]
    };

    private static FleetRobotIdentity Identity(string code, string? displayName = null) =>
        new(code, "PHYSICAL", displayName, false, "campus-v1", "map");

    private static FleetTelemetryReport TelemetryReport(
        string code,
        DateTimeOffset reportedAt,
        long seq = 1,
        string mapKey = "campus-v1",
        string? hostId = null,
        string? hostname = null) =>
        new(code, Guid.NewGuid(), seq, reportedAt, mapKey, "map", null, "IDLE", null, true, true, null, 90.0, null, hostId, hostname);

    private sealed class MutableClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class ThrowingHostTracker : IFleetRobotHostTracker
    {
        public Task RecordHostSeenAsync(string robotCode, string? rawHostId, string? rawHostname, DateTimeOffset seenAt, string source, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Simulated SQL outage");
    }

    private sealed class NoopConfirmationStore : IFleetRobotConnectionConfirmationStore
    {
        public Task<bool> TryRecordFirstAcceptedAsync(string robotCode, byte[] verifiedCredentialHash, string mapKey, string frameId, DateTimeOffset acceptedAt, CancellationToken cancellationToken) =>
            Task.FromResult(false);
    }

    private sealed class InMemoryTelemetryStore : IFleetTelemetryStore
    {
        private readonly Dictionary<string, FleetTelemetrySnapshot> snapshots = new(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, FleetRejectedReport> rejected = new(StringComparer.OrdinalIgnoreCase);

        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken)
        {
            snapshots[snapshot.Robot.RobotCode] = snapshot;
            return Task.FromResult(new FleetTelemetryApplyResult(true, snapshot));
        }

        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => snapshots.Values.ToArray();
        public void RecordRejected(string robotCode, FleetRejectedReport report) => rejected[robotCode] = report;
        public FleetRejectedReport? GetLatestRejected(string robotCode) => rejected.GetValueOrDefault(robotCode);
    }

    private sealed class InMemoryDiagnosticsStore : IRobotDiagnosticsStore
    {
        private readonly Dictionary<string, RobotDiagnosticsSnapshot> snapshots = new(StringComparer.OrdinalIgnoreCase);

        public Task<bool> ApplyAsync(RobotDiagnosticsSnapshot snapshot, CancellationToken cancellationToken)
        {
            snapshots[snapshot.RobotCode] = snapshot;
            return Task.FromResult(true);
        }

        public RobotDiagnosticsSnapshot? GetLatest(string robotCode) => snapshots.GetValueOrDefault(robotCode);
        public IReadOnlyList<RobotDiagnosticsSnapshot> GetAll() => snapshots.Values.ToArray();
    }

    private sealed class InMemoryHostAndRobotRepository(IReadOnlyList<Robot> robots) : IRobotHostRepository, IPhysicalRobotRepository
    {
        public int RecordCalls { get; private set; }
        public int WriteCalls { get; private set; }
        public List<AuditLog> AuditLogs { get; } = [];

        public Task RecordAsync(
            string robotCode,
            NormalizedRobotHostIdentity identity,
            DateTimeOffset seenAt,
            string source,
            Func<Robot, IReadOnlyList<Robot>, RobotHostChangePlan> planChanges,
            CancellationToken cancellationToken)
        {
            RecordCalls++;
            var robot = robots.SingleOrDefault(r => string.Equals(r.RobotCode, robotCode, StringComparison.OrdinalIgnoreCase));
            if (robot is null) return Task.CompletedTask;

            IReadOnlyList<Robot> others = identity.HostId is null
                ? []
                : robots.Where(r => r.Id != robot.Id && string.Equals(r.LastHostId, identity.HostId, StringComparison.OrdinalIgnoreCase)).ToArray();

            var plan = planChanges(robot, others);
            if (!plan.HasChanges) return Task.CompletedTask;

            WriteCalls++;
            if (plan.ReportingRobot is { } reporting)
            {
                robot.LastHostId = reporting.LastHostId;
                robot.LastHostname = reporting.LastHostname;
                robot.HostSeenAt = reporting.HostSeenAt;
                if (reporting.ClearHostMoved)
                {
                    robot.HostMovedToRobotId = null;
                    robot.HostMovedToRobot = null;
                    robot.HostMovedAt = null;
                }
            }

            foreach (var moved in plan.MovedRobots)
            {
                var other = robots.Single(r => r.Id == moved.RobotId);
                var target = robots.Single(r => r.Id == moved.MovedToRobotId);
                other.HostMovedToRobotId = moved.MovedToRobotId;
                other.HostMovedToRobot = target;
                other.HostMovedAt = moved.MovedAt;
            }

            AuditLogs.AddRange(plan.AuditLogs);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsAsync(CancellationToken cancellationToken) => Task.FromResult(robots);
        public Task<IReadOnlyList<RobotCommand>> ListOpenLoadMapCommandsAsync(CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<RobotCommand>>([]);
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksAsync(CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public Task<IReadOnlyList<UpcomingTourTarget>> ListUpcomingTourTargetsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<UpcomingTourTarget>>([]);
        public Task<IReadOnlyList<string>> ListRobotCodesAsync(CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<string>>(robots.Select(r => r.RobotCode).ToArray());
        public Task<bool> TryInsertRegisteredRobotAsync(Robot robot, AuditLog auditLog, CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
