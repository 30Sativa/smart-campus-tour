using System.Reflection;
using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Commands.RecordMapDeployment;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class RobotSelfLoadMapTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 7, 10, 0, 0, TimeSpan.Zero);
    private static readonly byte[] ShaA = SHA256.HashData("map-a"u8);
    private static readonly byte[] ShaB = SHA256.HashData("map-b"u8);

    [Fact]
    public void LoadMapFactory_SetsPurposeAndNullableTourFields_AndCancelSupersededClosesIt()
    {
        var robotId = Guid.NewGuid();
        var mapId = Guid.NewGuid();
        var cmd = RobotCommand.LoadMap(robotId, mapId, "campus-v1", "map", ShaA, T0, null);

        Assert.Equal(RobotCommandKinds.LoadMap, cmd.Kind);
        Assert.Equal(RobotCommandPurposes.LoadMap, cmd.Purpose);
        Assert.Null(cmd.TourId);
        Assert.Null(cmd.LegId);
        Assert.Null(cmd.LegKind);
        Assert.Equal(mapId, cmd.MapVersionId);
        Assert.Equal("campus-v1", cmd.MapKey);
        Assert.Equal("map", cmd.FrameId);
        Assert.Equal(ShaA, cmd.PackageSha256);
        Assert.Equal(RobotCommandStates.Pending, cmd.State);
        Assert.True(cmd.IsOpen);

        cmd.CancelSuperseded(T0.AddSeconds(5));
        Assert.Equal(RobotCommandStates.Cancelled, cmd.State);
        Assert.Equal(RobotCommandStates.Cancelled, cmd.Outcome);
        Assert.False(cmd.IsOpen);
        Assert.Equal("SUPERSEDED", cmd.ReasonCode);

        var unload = RobotCommand.LoadMap(robotId, null, null, null, null, T0, null);
        Assert.Null(unload.MapVersionId);
        Assert.Null(unload.MapKey);
        Assert.Null(unload.FrameId);
        Assert.Null(unload.PackageSha256);
        Assert.True(unload.IsOpen);
    }

    [Fact]
    public async Task Poll_DeliversLoadMapEvenWhenCommandsDisabledAndWithoutAcceptedTelemetry()
    {
        var clock = new FixedClock(T0);
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-01", SourceType = "PHYSICAL" };
        var loadMap = RobotCommand.LoadMap(robot.Id, Guid.NewGuid(), "campus-v1", "map", ShaA, T0, null);
        var state = new TourRepoState(loadMap);
        var handler = new PollRobotCommandCommandHandler(
            state.CreateProxy(), ThrowProxy<IRegistrationRepository>(), RouteRevisionsProxy(robot),
            new StubTelemetryStore(), new FleetCommandSettings(enabled: false), clock);

        var stream1 = Guid.NewGuid();
        var first = await handler.Handle(new PollRobotCommandCommand("AMR-01", stream1), CancellationToken.None);
        Assert.NotNull(first.Command);
        Assert.Equal(loadMap.Id, first.Command!.Id);
        Assert.Equal(RobotCommandStates.Delivered, loadMap.State);
        Assert.Equal(stream1, loadMap.DeliveredStreamId);

        // Same stream gets the same open command idempotently; a different stream does not.
        var repeat = await handler.Handle(new PollRobotCommandCommand("AMR-01", stream1), CancellationToken.None);
        Assert.Equal(loadMap.Id, repeat.Command?.Id);

        var other = await handler.Handle(new PollRobotCommandCommand("AMR-01", Guid.NewGuid()), CancellationToken.None);
        Assert.Null(other.Command);
    }

    [Fact]
    public async Task Poll_DeliversALoadMapAssignedBeforeTheRobotEverConnected_WhenItFirstPolls()
    {
        // Assigned while the MiniPC had no key installed; the robot polls for the first time a day later.
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-07", SourceType = "PHYSICAL" };
        var loadMap = RobotCommand.LoadMap(robot.Id, Guid.NewGuid(), "betea-v2", "map", ShaA, T0, null);
        var clock = new FixedClock(T0.AddDays(1));
        var state = new TourRepoState(loadMap);
        var handler = new PollRobotCommandCommandHandler(
            state.CreateProxy(), ThrowProxy<IRegistrationRepository>(), RouteRevisionsProxy(robot),
            new StubTelemetryStore(), new FleetCommandSettings(enabled: false, legResultTimeoutSeconds: 60), clock);

        var stream = Guid.NewGuid();
        var polled = await handler.Handle(new PollRobotCommandCommand("AMR-07", stream), CancellationToken.None);
        Assert.Equal(loadMap.Id, polled.Command?.Id);
        Assert.Equal(RobotCommandStates.Delivered, loadMap.State);
        Assert.Equal(T0.AddDays(1), loadMap.DeliveredAt);
        Assert.Null(state.LastFailure);
    }

    [Fact]
    public async Task ReportResult_LoadMapArrivedUpdatesLoaded_AndFailedRecordsErrorWithoutChangingLoaded()
    {
        var clock = new FixedClock(T0);
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-01", SourceType = "PHYSICAL" };
        var mapId = Guid.NewGuid();
        var stream = Guid.NewGuid();
        var cmd = RobotCommand.LoadMap(robot.Id, mapId, "campus-v1", "map", ShaA, T0, null);
        cmd.Deliver(stream, T0.AddSeconds(1));

        var state = new TourRepoState(cmd);
        var handler = new ReportCommandResultCommandHandler(
            state.CreateProxy(), ThrowProxy<IRegistrationRepository>(), RouteRevisionsProxy(robot), clock, ThrowProxy<ITourVoteRepository>());

        var accepted = await handler.Handle(new ReportCommandResultCommand(
            "AMR-01", cmd.Id, null, stream, CommandResultPhases.Accepted, null, null, T0.AddSeconds(2)), CancellationToken.None);
        Assert.Equal(new CommandResultAck(true, false, RobotCommandStates.Accepted), accepted);

        var dupAccepted = await handler.Handle(new ReportCommandResultCommand(
            "AMR-01", cmd.Id, null, stream, CommandResultPhases.Accepted, null, null, T0.AddSeconds(2)), CancellationToken.None);
        Assert.True(dupAccepted.Duplicate);

        var arrived = await handler.Handle(new ReportCommandResultCommand(
            "AMR-01", cmd.Id, null, stream, CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, T0.AddSeconds(5),
            new MapLoadResultPayload(mapId, Convert.ToHexStringLower(ShaA), "campus-v1", "map", true)), CancellationToken.None);
        Assert.Equal(new CommandResultAck(true, false, RobotCommandStates.Arrived), arrived);
        Assert.False(cmd.IsOpen);
        Assert.Equal(mapId, state.LastSuccess?.MapVersionId);
        Assert.Equal(ShaA, state.LastSuccess?.Sha256);

        // FAILED on a second LoadMap keeps previous LastSuccess untouched and records failure.
        var cmd2 = RobotCommand.LoadMap(robot.Id, Guid.NewGuid(), "campus-v2", "map", ShaB, T0.AddSeconds(10), null);
        cmd2.Deliver(stream, T0.AddSeconds(11));
        state.Current = cmd2;

        var failed = await handler.Handle(new ReportCommandResultCommand(
            "AMR-01", cmd2.Id, null, stream, CommandResultPhases.Terminal, RobotCommandStates.Failed, "CHECKSUM_MISMATCH", T0.AddSeconds(15)), CancellationToken.None);
        Assert.Equal(new CommandResultAck(true, false, RobotCommandStates.Failed), failed);
        Assert.False(cmd2.IsOpen);
        Assert.Equal("CHECKSUM_MISMATCH", state.LastFailure?.Reason);
        Assert.Equal(mapId, state.LastSuccess?.MapVersionId);
    }

    [Fact]
    public async Task ReportResult_SetInitialPoseUpdatesRobotTimestampOnlyOnArrival()
    {
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-POSE", SourceType = "PHYSICAL" };
        var stream = Guid.NewGuid();
        var actor = Guid.NewGuid();
        var command = RobotCommand.SetInitialPose(robot.Id, "room-a-v1", "map", 1m, 2m, 0m, T0, actor);
        command.Deliver(stream, T0.AddSeconds(1));
        command.Accept(T0.AddSeconds(2));
        var state = new TourRepoState(command);
        var poiChecks = CreateProxy<IPoiCheckRunRepository>((method, _) => method.Name switch
        {
            nameof(IPoiCheckRunRepository.LockPhysicalRobotAsync) => Task.FromResult<Robot?>(robot),
            nameof(IPoiCheckRunRepository.FlushAsync) => Task.CompletedTask,
            _ => throw new NotSupportedException($"Unexpected POI repository call: {method.Name}")
        });
        var handler = new ReportCommandResultCommandHandler(
            state.CreateProxy(), ThrowProxy<IRegistrationRepository>(), RouteRevisionsProxy(robot), new FixedClock(T0.AddSeconds(5)),
            ThrowProxy<ITourVoteRepository>(), poiCheckRuns: poiChecks);

        await handler.Handle(new ReportCommandResultCommand("AMR-POSE", command.Id, null, stream,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, T0.AddSeconds(5)), CancellationToken.None);

        Assert.Equal(T0.AddSeconds(5), robot.LastInitialPoseAt);
        Assert.Equal(RobotCommandStates.Arrived, command.State);
    }

    [Fact]
    public async Task Sweeper_ClosesAnUnansweredSetInitialPose_WithoutRecordingANavigationError()
    {
        var settings = new FleetCommandSettings(navCommandTimeoutSeconds: 90);
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-POSE", SourceType = "PHYSICAL", NavActive = true };
        var poiChecks = CreateProxy<IPoiCheckRunRepository>((method, _) => method.Name switch
        {
            nameof(IPoiCheckRunRepository.LockPhysicalRobotAsync) => Task.FromResult<Robot?>(robot),
            _ => throw new NotSupportedException($"Unexpected POI repository call: {method.Name}")
        });
        var clock = new FixedClock(T0.AddSeconds(90));

        // 1. The robot went offline before it polled: only the sweeper is left to close the command.
        var pending = RobotCommand.SetInitialPose(robot.Id, "room-a-v1", "map", 1m, 2m, 0m, T0, null);
        var state = new TourRepoState(pending);
        var sweeper = new SweepRobotCommandCommandHandler(state.CreateProxy(), ThrowProxy<IRegistrationRepository>(),
            RouteRevisionsProxy(robot), new StubTelemetryStore(), settings, clock, poiCheckRuns: poiChecks);
        Assert.False(await sweeper.Handle(new SweepRobotCommandCommand(pending.Id), CancellationToken.None));
        Assert.True(pending.IsOpen);

        clock.Now = T0.AddSeconds(91);
        Assert.True(await sweeper.Handle(new SweepRobotCommandCommand(pending.Id), CancellationToken.None));
        Assert.Equal(RobotCommandStates.Expired, pending.State);
        Assert.Equal("INITIAL_POSE_TIMEOUT", pending.ReasonCode);
        Assert.False(pending.IsOpen);

        // 2. Delivered but never answered: it fails, and Nav2 itself is not reported as broken (as when poll closes it).
        var delivered = RobotCommand.SetInitialPose(robot.Id, "room-a-v1", "map", 1m, 2m, 0m, T0, null);
        delivered.Deliver(Guid.NewGuid(), T0.AddSeconds(1));
        state.Current = delivered;
        clock.Now = T0.AddSeconds(92);
        Assert.True(await sweeper.Handle(new SweepRobotCommandCommand(delivered.Id), CancellationToken.None));
        Assert.Equal(RobotCommandStates.Failed, delivered.State);
        Assert.Equal("INITIAL_POSE_TIMEOUT", delivered.ReasonCode);
        Assert.Null(robot.LastNavErrorCode);
        Assert.True(robot.NavActive);
    }

    [Fact]
    public async Task Sweeper_NeverExpiresAnUndeliveredLoadMap_AndFailsADeliveredOneLoadTimeoutAfterDelivery_WithoutTouchingAnyTour()
    {
        var settings = new FleetCommandSettings(legResultTimeoutSeconds: 60);
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-01", SourceType = "PHYSICAL" };

        // 1. PENDING (robot never connected, or awaiting its map) has no clock: still open a day later.
        var pending = RobotCommand.LoadMap(robot.Id, Guid.NewGuid(), "campus-v1", "map", ShaA, T0, null);
        Assert.Null(RobotCommandTimeouts.Decide(pending, null, T0.AddSeconds(61), settings));
        Assert.Null(RobotCommandTimeouts.Decide(pending, null, T0.AddDays(1), settings));

        var clock = new FixedClock(T0.AddDays(1));
        var state = new TourRepoState(pending);
        var sweeper = new SweepRobotCommandCommandHandler(
            state.CreateProxy(), ThrowProxy<IRegistrationRepository>(), RouteRevisionsProxy(robot), new StubTelemetryStore(), settings, clock);
        Assert.False(await sweeper.Handle(new SweepRobotCommandCommand(pending.Id), CancellationToken.None));
        Assert.Equal(RobotCommandStates.Pending, pending.State);
        Assert.True(pending.IsOpen);
        Assert.Null(state.LastFailure);

        // 2. Delivered: the clock runs from DeliveredAt, also once accepted -> FAILED + LOAD_TIMEOUT (never UNKNOWN).
        var accepted = RobotCommand.LoadMap(robot.Id, Guid.NewGuid(), "campus-v1", "map", ShaA, T0, null);
        accepted.Deliver(Guid.NewGuid(), T0.AddHours(1));
        accepted.Accept(T0.AddHours(1).AddSeconds(50));
        Assert.Null(RobotCommandTimeouts.Decide(accepted, null, T0.AddHours(1).AddSeconds(59), settings));
        state.Current = accepted;
        clock.Now = T0.AddHours(1).AddSeconds(61);
        Assert.True(await sweeper.Handle(new SweepRobotCommandCommand(accepted.Id), CancellationToken.None));
        Assert.Equal(RobotCommandStates.Failed, accepted.State);
        Assert.Equal(RobotCommandStates.Failed, accepted.Outcome);
        Assert.Equal("LOAD_TIMEOUT", accepted.ReasonCode);
        Assert.False(accepted.IsOpen);
    }

    [Fact]
    public async Task RecordMapDeployment_EnforcesMachineChecksAndPassesWithLocalizationOnly()
    {
        var clock = new FixedClock(T0.AddMinutes(5));
        var mapId = Guid.NewGuid();
        var robotId = Guid.NewGuid();
        var area = new MapArea { AreaKey = "campus", DisplayName = "Campus" };
        var map = new MapVersion
        {
            Id = mapId, AreaKey = "campus", AreaKeyNavigation = area, VersionNumber = 1,
            MapKey = "campus-v1", FrameId = "map", PackageSha256 = ShaA
        };
        var robot = new Robot
        {
            Id = robotId, RobotCode = "AMR-01", SourceType = "PHYSICAL",
            FirstAcceptedSyncAt = T0, AssignedMapVersionId = mapId, AssignedMapVersion = map,
            MapAssignedAt = T0.AddMinutes(1)
        };
        var repo = new StubMapVersionRepo(map, robot);
        var telemetry = new StubTelemetryStore();
        var fleetSyncSettings = new FleetSyncSettings(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(5));
        var handler = new RecordMapDeploymentCommandHandler(
            repo, new StubRequestLock(), telemetry, fleetSyncSettings, new CloudinarySettings(), clock);

        RecordMapDeploymentCommand Cmd(string? sha = null, bool loc = true) => new(
            Guid.NewGuid(), mapId,
            new RecordMapDeploymentRequest(Guid.NewGuid(), "AMR-01", sha ?? Convert.ToHexStringLower(ShaA), loc, "Đã kiểm định vị."));

        // 1. Open LoadMap -> MAP_LOAD_PENDING
        repo.OpenLoadMap = RobotCommand.LoadMap(robotId, mapId, "campus-v1", "map", ShaA, T0.AddMinutes(1), null);
        var pendingErr = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Cmd(), CancellationToken.None));
        Assert.Equal(RobotMapReadiness.MapLoadPendingCode, pendingErr.Code);

        // 2. No open LoadMap, no RobotMapLoad -> MAP_NOT_LOADED
        repo.OpenLoadMap = null;
        var notLoadedErr = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Cmd(), CancellationToken.None));
        Assert.Equal(RobotMapReadiness.MapNotLoadedCode, notLoadedErr.Code);

        // 3. LoadMap failed after assign -> MAP_LOAD_FAILED
        repo.MapLoad = new RobotMapLoad
        {
            RobotId = robotId, LastMapLoadErrorCode = "DOWNLOAD_FAILED", LastMapLoadErrorAt = T0.AddMinutes(2), UpdatedAt = T0.AddMinutes(2)
        };
        var failedErr = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Cmd(), CancellationToken.None));
        Assert.Equal(RobotMapReadiness.MapLoadFailedCode, failedErr.Code);

        // 4. Request SHA mismatch -> MAP_CHECKSUM_MISMATCH
        var shaErr = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Cmd(Convert.ToHexStringLower(ShaB)), CancellationToken.None));
        Assert.Equal("MAP_CHECKSUM_MISMATCH", shaErr.Code);

        // 5. Loaded correctly, but telemetry is before MapLoadedAt -> ROBOT_NOT_REPORTING
        repo.MapLoad = new RobotMapLoad
        {
            RobotId = robotId, LoadedMapVersionId = mapId, LoadedPackageSha256 = ShaA,
            MapLoadedAt = T0.AddMinutes(4), UpdatedAt = T0.AddMinutes(4)
        };
        telemetry.Snapshots.Add(new FleetTelemetrySnapshot(
            new FleetRobotIdentity("AMR-01", "PHYSICAL", null, false, "campus-v1", "map"),
            new FleetTelemetryReport("AMR-01", Guid.NewGuid(), 1, T0.AddMinutes(3), "campus-v1", "map", null, "IDLE", null, true, true, null, 90),
            T0.AddMinutes(3)));
        var staleTelErr = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Cmd(), CancellationToken.None));
        Assert.Equal(RobotMapReadiness.NotReportingCode, staleTelErr.Code);

        // 6. Fresh telemetry after MapLoadedAt + LocalizationPassed = true -> PASS with DisplayPassed = true
        telemetry.Snapshots.Clear();
        telemetry.Snapshots.Add(new FleetTelemetrySnapshot(
            new FleetRobotIdentity("AMR-01", "PHYSICAL", null, false, "campus-v1", "map"),
            new FleetTelemetryReport("AMR-01", Guid.NewGuid(), 2, T0.AddMinutes(5), "campus-v1", "map", null, "IDLE", null, true, true, null, 90),
            T0.AddMinutes(5)));
        var passed = await handler.Handle(Cmd(loc: true), CancellationToken.None);
        Assert.True(passed.Passed);
        Assert.True(passed.LocalizationPassed);
        Assert.True(passed.DisplayPassed);
    }

    [Fact]
    public async Task GetMapPackage_RobotCanDownloadOnlyItsAssignedMap()
    {
        var mapAId = Guid.NewGuid();
        var mapBId = Guid.NewGuid();
        var area = new MapArea { AreaKey = "campus", DisplayName = "Campus" };
        var mapA = new MapVersion { Id = mapAId, AreaKey = "campus", AreaKeyNavigation = area, VersionNumber = 1, MapKey = "a", FrameId = "map", PackageFileName = "a.zip", PackageBytes = [1, 2, 3], PackageSha256 = ShaA };
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "AMR-01", SourceType = "PHYSICAL", AssignedMapVersionId = mapAId };
        var repo = new StubMapVersionRepo(mapA, robot);
        var handler = new GetMapPackageQueryHandler(repo);

        var ok = await handler.Handle(new GetMapPackageQuery(mapAId, "AMR-01"), CancellationToken.None);
        Assert.Equal("a.zip", ok.FileName);

        await Assert.ThrowsAsync<ForbiddenException>(() => handler.Handle(new GetMapPackageQuery(mapBId, "AMR-01"), CancellationToken.None));
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static T ThrowProxy<T>() where T : class =>
        CreateProxy<T>((_, _) => throw new NotSupportedException($"Unexpected call on {typeof(T).Name}"));

    private static IRouteRevisionRepository RouteRevisionsProxy(Robot robot) =>
        CreateProxy<IRouteRevisionRepository>((method, args) => method.Name switch
        {
            nameof(IRouteRevisionRepository.FindPhysicalRobotAsync) =>
                Task.FromResult(robot.RobotCode == (string)args![0]! ? robot : null),
            nameof(IRouteRevisionRepository.GetRobotCodeAsync) =>
                Task.FromResult(robot.Id == (Guid)args![0]! ? robot.RobotCode : null),
            _ => throw new NotSupportedException(method.Name)
        });

    private static T CreateProxy<T>(Func<MethodInfo, object?[]?, object?> handler) where T : class
    {
        var proxy = DispatchProxy.Create<T, DelegateProxy>();
        ((DelegateProxy)(object)proxy).Handler = handler;
        return proxy;
    }

    public class DelegateProxy : DispatchProxy
    {
        public Func<MethodInfo, object?[]?, object?> Handler { get; set; } = null!;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Handler(targetMethod!, args);
    }

    private sealed class TourRepoState(RobotCommand? current)
    {
        public RobotCommand? Current { get; set; } = current;
        public (Guid RobotId, Guid? MapVersionId, byte[]? Sha256, DateTimeOffset At)? LastSuccess { get; private set; }
        public (Guid RobotId, string Reason, DateTimeOffset At)? LastFailure { get; private set; }

        public ITourManagementRepository CreateProxy() =>
            RobotSelfLoadMapTests.CreateProxy<ITourManagementRepository>((method, args) => method.Name switch
            {
                nameof(ITourManagementRepository.FindCommandAsync) or nameof(ITourManagementRepository.LockCommandAsync) =>
                    Task.FromResult(Current?.Id == (Guid)args![0]! ? Current : null),
                nameof(ITourManagementRepository.FindOpenLoadMapAsync) or nameof(ITourManagementRepository.LockOpenLoadMapAsync) =>
                    Task.FromResult(Current is { Kind: RobotCommandKinds.LoadMap, IsOpen: true } && Current.RobotId == (Guid)args![0]! ? Current : null),
                nameof(ITourManagementRepository.FindOpenCommandTourAsync) => Task.FromResult<Guid?>(null),
                nameof(ITourManagementRepository.RecordMapLoadSuccessAsync) => RecordSuccess((Guid)args![0]!, (Guid?)args[1], (byte[]?)args[2], (DateTimeOffset)args[3]!),
                nameof(ITourManagementRepository.RecordMapLoadFailureAsync) => RecordFailure((Guid)args![0]!, (string)args[1]!, (DateTimeOffset)args[2]!),
                _ => throw new NotSupportedException(method.Name)
            });

        private Task RecordSuccess(Guid robotId, Guid? mapId, byte[]? sha, DateTimeOffset now)
        {
            LastSuccess = (robotId, mapId, sha, now);
            return Task.CompletedTask;
        }

        private Task RecordFailure(Guid robotId, string reason, DateTimeOffset now)
        {
            LastFailure = (robotId, reason, now);
            return Task.CompletedTask;
        }
    }

    private sealed class StubTelemetryStore : IFleetTelemetryStore
    {
        public List<FleetTelemetrySnapshot> Snapshots { get; } = [];
        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) => throw new NotSupportedException();
        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => Snapshots;
        public void RecordRejected(string robotCode, FleetRejectedReport report) { }
        public FleetRejectedReport? GetLatestRejected(string robotCode) => null;
    }

    private sealed class StubRequestLock : IMapPoiRequestLock
    {
        public Task LockRequestAsync(Guid actorUserId, Guid requestId, string scope, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class StubMapVersionRepo(MapVersion map, Robot robot) : IMapVersionRepository
    {
        public RobotMapLoad? MapLoad { get; set; }
        public RobotCommand? OpenLoadMap { get; set; }
        public List<MapDeploymentCheck> Checks { get; } = [];

        public Task<MapVersion?> FindMapVersionAsync(Guid id, bool includePackage, CancellationToken cancellationToken) =>
            Task.FromResult(map.Id == id ? map : null);
        public Task<Robot?> FindPhysicalRobotAsync(string robotCode, CancellationToken cancellationToken) =>
            Task.FromResult(robot.RobotCode == robotCode ? robot : null);
        public Task<Robot?> ReadRobotForReadinessAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult(robot.Id == robotId ? robot : null);
        public Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult(MapLoad);
        public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult(OpenLoadMap);
        public Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
            Task.FromResult<MapDeploymentCheck?>(null);
        public Task LockMapPreparationStateAsync(Guid mapVersionId, CancellationToken cancellationToken) => Task.CompletedTask;
        public Task<bool> IsMapVersionRetiredAsync(Guid mapVersionId, CancellationToken cancellationToken) => Task.FromResult(false);
        public Task LockRobotDeploymentStateAsync(Guid robotId, CancellationToken cancellationToken) => Task.CompletedTask;
        public Task<bool> LockAndReadConnectionConfirmationAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult(robot.FirstAcceptedSyncAt is not null);
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult(Checks.OrderByDescending(c => c.CheckedAt).FirstOrDefault());
        public void Add(MapDeploymentCheck deploymentCheck) => Checks.Add(deploymentCheck);
        public void AddAuditLog(AuditLog auditLog) { }
        public Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task LockNewAreaNamesAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapVersion?> FindMapUploadRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int versionNumber, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] packageSha256, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(byte[] packageSha256, Guid? excludeMapVersionId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? areaKey, int take, bool includeRetired, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid mapVersionId, Guid? robotId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task SetMapVersionRetirementAsync(Guid mapVersionId, DateTimeOffset? retiredAt, Guid? retiredByUserId, string? reason, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public void Add(MapArea area) => throw new NotSupportedException();
        public void Add(MapVersion mapVersion) => throw new NotSupportedException();
    }
}
