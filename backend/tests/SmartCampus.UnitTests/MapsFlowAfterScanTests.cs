using FluentValidation;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Commands.SetRobotInitialPose;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Mapping.Commands.StartMappingSession;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class MapsFlowAfterScanTests
{
    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class StubPollTracker(DateTimeOffset? lastPollAt) : IRobotCommandPollTracker
    {
        public void Record(Guid robotId, DateTimeOffset at) { }
        public DateTimeOffset? LastPollAt(Guid robotId) => lastPollAt;
    }

    private sealed class FakePreviewStore : IMappingPreviewStore
    {
        public MappingPreviewFrame? Get(Guid sessionId) => null;
        public bool TryPut(Guid sessionId, MappingPreviewFrame frame, TimeSpan minimumGap) => false;
        public void Remove(Guid sessionId) { }
    }

    private sealed class FakeNotifier : IMappingSessionNotifier
    {
        public void SessionUpdated(Guid sessionId, string state) { }
        public void PreviewUpdated(Guid sessionId, DateTimeOffset receivedAt) { }
        public void Completed(Guid sessionId, Guid mapVersionId) { }
    }

    [Fact]
    public async Task A1_UncheckedAssignedVersion_IsReplacedAndAudited()
    {
        var now = new DateTimeOffset(2026, 12, 13, 8, 0, 0, TimeSpan.Zero);
        var area = new MapArea { AreaKey = "room-huong", DisplayName = "phòng Cô Hương" };
        var newVersion = new MapVersion { Id = Guid.NewGuid(), AreaKey = "room-huong", VersionNumber = 2, MapKey = "room-huong-v2", FrameId = "map", PackageSha256 = new byte[32] };
        var repo = new RecordingMapVersionRepo(checkedVersion: false);

        var result = await UncheckedMapVersionReplacer.ApplyAsync(repo, area, newVersion, Guid.NewGuid(), now, CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal("amr_02", result.RobotCode);
        Assert.Equal(1, result.ReplacedVersionNumber);
        Assert.Equal("replaced_by v2", UncheckedMapVersionReplacer.RetireReason(2));
        Assert.Equal("amr_02 chuyển v1 → v2 (v1 chưa kiểm)", UncheckedMapVersionReplacer.AuditSummary("amr_02", 1, 2));
        Assert.Equal(1, repo.ReplaceCalls);
    }

    [Fact]
    public async Task A1_CheckedAssignedVersion_IsLeftUntouched()
    {
        var now = new DateTimeOffset(2026, 12, 13, 8, 0, 0, TimeSpan.Zero);
        var area = new MapArea { AreaKey = "room-huong", DisplayName = "phòng Cô Hương" };
        var newVersion = new MapVersion { Id = Guid.NewGuid(), AreaKey = "room-huong", VersionNumber = 2, MapKey = "room-huong-v2", FrameId = "map", PackageSha256 = new byte[32] };
        var repo = new RecordingMapVersionRepo(checkedVersion: true);

        var result = await UncheckedMapVersionReplacer.ApplyAsync(repo, area, newVersion, Guid.NewGuid(), now, CancellationToken.None);

        Assert.Null(result);
    }

    [Fact]
    public void A2_MappingStartRules_AllowsSameAreaUnchecked_RejectsSameAreaChecked()
    {
        var now = new DateTimeOffset(2026, 12, 13, 8, 0, 0, TimeSpan.Zero);
        var settings = new MappingSettings();
        var robot = new Robot
        {
            Id = Guid.NewGuid(),
            RobotCode = "amr_02",
            CredentialHash = new byte[32],
            FirstAcceptedSyncAt = now.AddMinutes(-10),
            AssignedMapVersionId = Guid.NewGuid()
        };

        var uncheckedFacts = new MappingStartFacts(robot, now.AddSeconds(-2), null, null, false,
            TargetAreaKey: "room-huong", AssignedAreaKey: "room-huong", AssignedVersionChecked: false);
        Assert.Null(MappingStartRules.Check(uncheckedFacts, now, settings));

        var checkedFacts = new MappingStartFacts(robot, now.AddSeconds(-2), null, null, false,
            TargetAreaKey: "room-huong", AssignedAreaKey: "room-huong", AssignedVersionChecked: true);
        var block = MappingStartRules.Check(checkedFacts, now, settings);
        Assert.NotNull(block);
        Assert.Equal(MappingStartRules.AssignedCode, block.Code);
        Assert.Equal("đang gán bản đã kiểm, gỡ gán trước", block.Message);
    }

    [Fact]
    public async Task A2_StartMapping_UncheckedSameArea_QueuesUnloadWithReassignAfterSave_ThenStartsAfterUnloadOr60s()
    {
        var now = new DateTimeOffset(2026, 12, 13, 8, 0, 0, TimeSpan.Zero);
        var clock = new FixedTime(now);
        var robotId = Guid.NewGuid();
        var actorId = Guid.NewGuid();
        var oldVersionId = Guid.NewGuid();
        var robot = new Robot
        {
            Id = robotId,
            RobotCode = "amr_02",
            SourceType = "PHYSICAL",
            CredentialHash = new byte[32],
            FirstAcceptedSyncAt = now.AddMinutes(-5),
            AssignedMapVersionId = oldVersionId,
            AssignedAreaKey = "room-huong",
            RowVersion = [1]
        };
        var area = new MapArea { AreaKey = "room-huong", DisplayName = "phòng Cô Hương" };
        var oldVersion = new MapVersion { Id = oldVersionId, AreaKey = "room-huong", VersionNumber = 1, MapKey = "room-huong-v1", FrameId = "map", PackageSha256 = new byte[32] };

        var sessionsRepo = new InMemoryMappingSessionRepo(robot, area);
        var mapsRepo = new SimpleMapRepo(area, oldVersion, isChecked: false);
        var poiRepo = new StubPoiCheckRunRepo(robot);
        var events = new MappingEventQueue();
        var handler = new StartMappingSessionCommandHandler(
            sessionsRepo, mapsRepo, events, new MappingSettings(), new StubPollTracker(now.AddSeconds(-2)), clock, poiRepo);

        var view = await handler.Handle(new StartMappingSessionCommand(actorId, Guid.NewGuid(), robotId, "room-huong", null), CancellationToken.None);

        Assert.True(view.ReassignRobotAfterSave);
        Assert.Null(robot.AssignedMapVersionId);
        Assert.Null(robot.AssignedAreaKey);
        Assert.Single(sessionsRepo.Commands);
        var unload = sessionsRepo.Commands[0];
        Assert.Equal(RobotCommandKinds.LoadMap, unload.Kind);
        Assert.Null(unload.MapVersionId);
        Assert.Null(sessionsRepo.Sessions[0].StartCommandId);

        // Before 60 s while unload is still open: do NOT queue StartMapping yet.
        var lifecycle = new MappingSessionLifecycle(sessionsRepo, new FakePreviewStore(), events);
        Assert.False(await lifecycle.EnsureStartAfterUnloadAsync(robotId, now.AddSeconds(30), CancellationToken.None));
        Assert.Null(sessionsRepo.Sessions[0].StartCommandId);

        // At 60 s timeout: cancel open unload and queue StartMapping.
        Assert.True(await lifecycle.EnsureStartAfterUnloadAsync(robotId, now.AddSeconds(60), CancellationToken.None));
        Assert.Equal(RobotCommandStates.Cancelled, unload.State);
        Assert.Equal("UNLOAD_TIMEOUT", unload.ReasonCode);
        Assert.NotNull(sessionsRepo.Sessions[0].StartCommandId);
        Assert.Contains(sessionsRepo.Commands, c => c.Kind == RobotCommandKinds.StartMapping);
    }

    [Fact]
    public async Task A3_SetInitialPose_Enforces409Gates_AndBounds_AndAcceptsValidPose()
    {
        var now = new DateTimeOffset(2026, 12, 13, 8, 0, 0, TimeSpan.Zero);
        var map = new MapVersion
        {
            Id = Guid.NewGuid(),
            AreaKey = "room-a",
            VersionNumber = 1,
            MapKey = "room-a-v1",
            FrameId = "map",
            OriginX = -2.0m,
            OriginY = -1.0m,
            OriginYaw = 0m,
            Resolution = 0.05m,
            ImageWidth = 100, // x in [-2.0, 3.0)
            ImageHeight = 80  // y in [-1.0, 3.0)
        };
        var robot = new Robot
        {
            Id = Guid.NewGuid(),
            RobotCode = "amr_02",
            SourceType = "PHYSICAL",
            NavActive = false,
            AssignedMapVersionId = map.Id,
            AssignedMapVersion = map,
            RowVersion = [1]
        };

        var poiRepo = new StubPoiCheckRunRepo(robot);
        var routeRepo = new StubRouteTestRepo();
        var mapsRepo = new SimpleMapRepo(new MapArea { AreaKey = "room-a", DisplayName = "Room A" }, map, isChecked: false);
        var handler = new SetRobotInitialPoseCommandHandler(poiRepo, mapsRepo, new FixedTime(now), routeRepo);

        // NAV_OFF
        var navOff = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SetRobotInitialPoseCommand(robot.Id, 0m, 0m, 0m, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal(SetRobotInitialPoseCommandHandler.NavOffCode, navOff.Code);

        // Open PoiCheckRun
        robot.NavActive = true;
        poiRepo.HasOpenPoiRun = true;
        var poiBusy = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SetRobotInitialPoseCommand(robot.Id, 0m, 0m, 0m, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal(SetRobotInitialPoseCommandHandler.PoiCheckActiveCode, poiBusy.Code);

        // Open RouteTestRun
        poiRepo.HasOpenPoiRun = false;
        routeRepo.HasOpenRun = true;
        var routeBusy = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SetRobotInitialPoseCommand(robot.Id, 0m, 0m, 0m, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal(SetRobotInitialPoseCommandHandler.RouteTestActiveCode, routeBusy.Code);

        // Out of bounds
        routeRepo.HasOpenRun = false;
        await Assert.ThrowsAsync<ValidationException>(() =>
            handler.Handle(new SetRobotInitialPoseCommand(robot.Id, 5.0m, 0m, 0m, Guid.NewGuid()), CancellationToken.None));

        // Valid pose
        var res = await handler.Handle(new SetRobotInitialPoseCommand(robot.Id, 0.5m, 1.0m, 90m, Guid.NewGuid()), CancellationToken.None);
        Assert.Equal("room-a-v1", res.MapKey);
        Assert.Equal("map", res.FrameId);
        Assert.Equal(90m, res.YawDeg);
        Assert.Equal(1.570796m, res.Yaw);
        Assert.Single(poiRepo.Commands);
        Assert.Equal(RobotCommandKinds.SetInitialPose, poiRepo.Commands[0].Kind);
        Assert.Equal(RobotCommandPurposes.Nav, poiRepo.Commands[0].Purpose);
    }

    [Fact]
    public async Task InitialPose_OpenStartNav_ClosedWhenTelemetryConfirmedNavAfterDelivery_OtherwiseRobotBusy()
    {
        // Map switch, then StartNav: telemetry reports nav on but the StartNav result never reached the backend.
        var now = new DateTimeOffset(2026, 12, 20, 3, 0, 0, TimeSpan.Zero);
        var map = new MapVersion
        {
            Id = Guid.NewGuid(), AreaKey = "room-a", VersionNumber = 2, MapKey = "room-a-v2", FrameId = "map",
            OriginX = -2.0m, OriginY = -1.0m, OriginYaw = 0m, Resolution = 0.05m, ImageWidth = 100, ImageHeight = 80
        };
        var robot = new Robot
        {
            Id = Guid.NewGuid(), RobotCode = "amr_02", SourceType = "PHYSICAL", NavActive = true,
            AssignedMapVersionId = map.Id, AssignedMapVersion = map, RowVersion = [1]
        };
        var poiRepo = new StubPoiCheckRunRepo(robot);
        var handler = new SetRobotInitialPoseCommandHandler(poiRepo,
            new SimpleMapRepo(new MapArea { AreaKey = "room-a", DisplayName = "Room A" }, map, isChecked: false),
            new FixedTime(now), new StubRouteTestRepo());
        var startNav = RobotCommand.StartNav(robot.Id, now.AddMinutes(-2), Guid.NewGuid());
        poiRepo.Add(startNav);
        SetRobotInitialPoseCommand Place() => new(robot.Id, 0.5m, 1.0m, 0m, Guid.NewGuid());

        // Undelivered StartNav: the NavActive seen is not its effect.
        robot.NavChangedAt = now.AddMinutes(-1);
        Assert.Equal(SetRobotInitialPoseCommandHandler.RobotBusyCode,
            (await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Place(), CancellationToken.None))).Code);

        // Delivered, but NavActive turned on before the delivery (left over from the old run).
        startNav.Deliver(Guid.NewGuid(), now.AddSeconds(-90));
        robot.NavChangedAt = now.AddMinutes(-3);
        Assert.Equal(SetRobotInitialPoseCommandHandler.RobotBusyCode,
            (await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(Place(), CancellationToken.None))).Code);
        Assert.True(startNav.IsOpen);

        // Telemetry reported nav on after the delivery: StartNav closes ARRIVED and the pose is queued.
        robot.NavChangedAt = now.AddSeconds(-60);
        var result = await handler.Handle(Place(), CancellationToken.None);
        Assert.False(startNav.IsOpen);
        Assert.Equal(RobotCommandStates.Arrived, startNav.State);
        Assert.Null(startNav.ReasonCode);
        Assert.Equal(RobotCommandKinds.SetInitialPose, poiRepo.Commands.Single(c => c.Id == result.CommandId).Kind);
        Assert.Contains(poiRepo.Audits, a => a.Action == "ROBOT_NAV_START_CONFIRMED_BY_TELEMETRY" && a.EntityId == startNav.Id.ToString("D"));

        // An open StopNav is never skipped.
        var other = new StubPoiCheckRunRepo(robot);
        var stopNav = RobotCommand.StopNav(robot.Id, now.AddSeconds(-30), Guid.NewGuid());
        stopNav.Deliver(Guid.NewGuid(), now.AddSeconds(-20));
        other.Add(stopNav);
        var stopHandler = new SetRobotInitialPoseCommandHandler(other,
            new SimpleMapRepo(new MapArea { AreaKey = "room-a", DisplayName = "Room A" }, map, isChecked: false),
            new FixedTime(now), new StubRouteTestRepo());
        Assert.Equal(SetRobotInitialPoseCommandHandler.RobotBusyCode,
            (await Assert.ThrowsAsync<ConflictException>(() => stopHandler.Handle(Place(), CancellationToken.None))).Code);
    }

    [Fact]
    public async Task InitialPose_FromLastSaved_PublishesTheStoredPose_AndAuditsTheSource()
    {
        // ADR-0100 update (17/12/2026): "Dùng lại" sends source = lastSaved; the stored pose on the assigned map is
        // what is published, and the audit names the source. Without a stored pose on that map it is refused.
        var now = new DateTimeOffset(2026, 12, 17, 1, 30, 0, TimeSpan.Zero);
        var map = new MapVersion
        {
            Id = Guid.NewGuid(), AreaKey = "room-a", VersionNumber = 1, MapKey = "room-a-v1", FrameId = "map",
            OriginX = -2.0m, OriginY = -1.0m, OriginYaw = 0m, Resolution = 0.05m, ImageWidth = 100, ImageHeight = 80
        };
        var robot = new Robot
        {
            Id = Guid.NewGuid(), RobotCode = "amr_02", SourceType = "PHYSICAL", NavActive = true,
            AssignedMapVersionId = map.Id, AssignedMapVersion = map, RowVersion = [1]
        };
        var poiRepo = new StubPoiCheckRunRepo(robot);
        var handler = new SetRobotInitialPoseCommandHandler(poiRepo,
            new SimpleMapRepo(new MapArea { AreaKey = "room-a", DisplayName = "Room A" }, map, isChecked: true), new FixedTime(now),
            new StubRouteTestRepo());

        var none = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(
            new SetRobotInitialPoseCommand(robot.Id, 0m, 0m, 0m, Guid.NewGuid(), InitialPoseSources.LastSaved), CancellationToken.None));
        Assert.Equal(SetRobotInitialPoseCommandHandler.NoSavedPoseCode, none.Code);

        // A pose saved on another map version is never offered back.
        robot.LastSavedPoseJson = RobotSavedPose.Serialize(new FleetSavedPose(1.5, 2.0, 90, Guid.NewGuid(), now.AddMinutes(-5)));
        robot.LastSavedPoseAt = now.AddMinutes(-5);
        Assert.Null(RobotSavedPose.ForAssignedMap(robot));
        Assert.Equal(SetRobotInitialPoseCommandHandler.NoSavedPoseCode, (await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(
            new SetRobotInitialPoseCommand(robot.Id, 0m, 0m, 0m, Guid.NewGuid(), InitialPoseSources.LastSaved), CancellationToken.None))).Code);

        robot.LastSavedPoseJson = RobotSavedPose.Serialize(new FleetSavedPose(1.5, 2.0, 90, map.Id, now.AddMinutes(-5)));
        var result = await handler.Handle(
            new SetRobotInitialPoseCommand(robot.Id, 0m, 0m, 0m, Guid.NewGuid(), InitialPoseSources.LastSaved), CancellationToken.None);
        Assert.Equal((1.5m, 2.0m, 90m), (result.X, result.Y, result.YawDeg));
        var audit = Assert.Single(poiRepo.Audits);
        Assert.Equal("ROBOT_INITIAL_POSE_SET", audit.Action);
        using var data = System.Text.Json.JsonDocument.Parse(audit.DataJson!);
        Assert.Equal("lastSaved", data.RootElement.GetProperty("source").GetString());
        Assert.Equal(1.5m, data.RootElement.GetProperty("x").GetDecimal());

        // A pose picked on the map is audited as manual.
        await handler.Handle(new SetRobotInitialPoseCommand(robot.Id, 0.5m, 1.0m, 0m, Guid.NewGuid()), CancellationToken.None);
        using var manual = System.Text.Json.JsonDocument.Parse(poiRepo.Audits[^1].DataJson!);
        Assert.Equal("manual", manual.RootElement.GetProperty("source").GetString());
    }

    [Fact]
    public void A3_PixelToMapConversion_FlipsYAxis_MatchesVerifiedPoiSample()
    {
        // Known sample map: origin=(-2.0, -1.0), resolution=0.05, width=100, height=80
        // Verified POI sits at pixel (u=40, v=20) from top-left:
        //   x = -2.0 + 40 * 0.05 = 0.0 m
        //   y = -1.0 + (80 - 20) * 0.05 = 2.0 m (if Y were NOT flipped it would be -1.0 + 20 * 0.05 = 0.0 m!)
        const decimal originX = -2.0m, originY = -1.0m, res = 0.05m;
        const int height = 80;
        const decimal u = 40m, v = 20m;

        var x = originX + u * res;
        var yFlipped = originY + (height - v) * res;
        var yWrongUnflipped = originY + v * res;

        Assert.Equal(0.0m, x);
        Assert.Equal(2.0m, yFlipped);
        Assert.NotEqual(yFlipped, yWrongUnflipped);
    }

    private sealed class RecordingMapVersionRepo(bool checkedVersion) : IMapVersionRepository
    {
        public int ReplaceCalls { get; private set; }
        public Task<MapVersionReplacementInfo?> TryReplaceUncheckedAssignedInAreaAsync(string areaKey, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken)
        {
            ReplaceCalls++;
            return Task.FromResult(checkedVersion ? null : new MapVersionReplacementInfo(1, Guid.NewGuid(), "amr_02"));
        }
        public Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<MapArea>>([]);
        public Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<MapAreaOption>>([]);
        public Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken ct) => Task.FromResult<MapArea?>(null);
        public Task LockNewAreaNamesAsync(CancellationToken ct) => Task.CompletedTask;
        public Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken ct) => Task.FromResult<MapArea?>(null);
        public Task<MapVersion?> FindMapUploadRequestAsync(Guid a, Guid r, CancellationToken ct) => Task.FromResult<MapVersion?>(null);
        public Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken ct) => Task.FromResult(1);
        public Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken ct) => Task.FromResult<MapVersion?>(null);
        public Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int n, CancellationToken ct) => Task.FromResult<MapVersion?>(null);
        public Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] s, CancellationToken ct) => Task.FromResult<int?>(null);
        public Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(byte[] s, Guid? ex, CancellationToken ct) => Task.FromResult<ActiveMapPackageMatch?>(null);
        public Task<MapVersion?> FindMapVersionAsync(Guid id, bool inc, CancellationToken ct) => Task.FromResult<MapVersion?>(null);
        public Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? k, int t, bool ir, CancellationToken ct) => Task.FromResult<IReadOnlyList<MapVersion>>([]);
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<Robot>>([]);
        public Task<Robot?> ReadRobotForReadinessAsync(Guid id, CancellationToken ct) => Task.FromResult<Robot?>(null);
        public Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotMapLoad?>(null);
        public Task<RobotCommand?> FindOpenLoadMapAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid a, Guid r, CancellationToken ct) => Task.FromResult<MapDeploymentCheck?>(null);
        public Task<Robot?> FindPhysicalRobotAsync(string c, CancellationToken ct) => Task.FromResult<Robot?>(null);
        public Task LockRobotDeploymentStateAsync(Guid id, CancellationToken ct) => Task.CompletedTask;
        public Task<bool> LockAndReadConnectionConfirmationAsync(Guid id, CancellationToken ct) => Task.FromResult(false);
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<MapDeploymentCheck?>(null);
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid m, Guid? r, CancellationToken ct) => Task.FromResult<MapDeploymentCheck?>(null);
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid m, CancellationToken ct) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public Task LockMapPreparationStateAsync(Guid m, CancellationToken ct) => Task.CompletedTask;
        public Task<bool> IsMapVersionRetiredAsync(Guid m, CancellationToken ct) => Task.FromResult(false);
        public Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid m, CancellationToken ct) => Task.FromResult((false, (DateTimeOffset?)null));
        public Task SetMapVersionRetirementAsync(Guid m, DateTimeOffset? r, Guid? u, string? reason, CancellationToken ct) => Task.CompletedTask;
        public Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid m, CancellationToken ct) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid m, CancellationToken ct) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public void Add(MapArea a) { }
        public void Add(MapVersion v) { }
        public void Add(MapDeploymentCheck c) { }
        public void AddAuditLog(AuditLog l) { }
    }

    private sealed class SimpleMapRepo(MapArea area, MapVersion version, bool isChecked) : IMapVersionRepository
    {
        public Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken ct) => Task.FromResult<MapArea?>(area.AreaKey == areaKey ? area : null);
        public Task<MapVersion?> FindMapVersionAsync(Guid id, bool inc, CancellationToken ct) => Task.FromResult<MapVersion?>(version.Id == id ? version : null);
        public Task<bool> HasPassedDeploymentCheckAsync(Guid mapVersionId, CancellationToken ct) => Task.FromResult(isChecked);
        public Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<MapArea>>([area]);
        public Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<MapAreaOption>>([]);
        public Task LockNewAreaNamesAsync(CancellationToken ct) => Task.CompletedTask;
        public Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken ct) => Task.FromResult<MapArea?>(area);
        public Task<MapVersion?> FindMapUploadRequestAsync(Guid a, Guid r, CancellationToken ct) => Task.FromResult<MapVersion?>(null);
        public Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken ct) => Task.FromResult(2);
        public Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken ct) => Task.FromResult<MapVersion?>(version);
        public Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int n, CancellationToken ct) => Task.FromResult<MapVersion?>(version);
        public Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] s, CancellationToken ct) => Task.FromResult<int?>(null);
        public Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(byte[] s, Guid? ex, CancellationToken ct) => Task.FromResult<ActiveMapPackageMatch?>(null);
        public Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? k, int t, bool ir, CancellationToken ct) => Task.FromResult<IReadOnlyList<MapVersion>>([version]);
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<Robot>>([]);
        public Task<Robot?> ReadRobotForReadinessAsync(Guid id, CancellationToken ct) => Task.FromResult<Robot?>(null);
        public Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotMapLoad?>(null);
        public Task<RobotCommand?> FindOpenLoadMapAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid a, Guid r, CancellationToken ct) => Task.FromResult<MapDeploymentCheck?>(null);
        public Task<Robot?> FindPhysicalRobotAsync(string c, CancellationToken ct) => Task.FromResult<Robot?>(null);
        public Task LockRobotDeploymentStateAsync(Guid id, CancellationToken ct) => Task.CompletedTask;
        public Task<bool> LockAndReadConnectionConfirmationAsync(Guid id, CancellationToken ct) => Task.FromResult(false);
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<MapDeploymentCheck?>(null);
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid m, Guid? r, CancellationToken ct) => Task.FromResult<MapDeploymentCheck?>(null);
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid m, CancellationToken ct) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public Task LockMapPreparationStateAsync(Guid m, CancellationToken ct) => Task.CompletedTask;
        public Task<bool> IsMapVersionRetiredAsync(Guid m, CancellationToken ct) => Task.FromResult(false);
        public Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid m, CancellationToken ct) => Task.FromResult((true, (DateTimeOffset?)null));
        public Task SetMapVersionRetirementAsync(Guid m, DateTimeOffset? r, Guid? u, string? reason, CancellationToken ct) => Task.CompletedTask;
        public Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid m, CancellationToken ct) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid m, CancellationToken ct) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);
        public void Add(MapArea a) { }
        public void Add(MapVersion v) { }
        public void Add(MapDeploymentCheck c) { }
        public void AddAuditLog(AuditLog l) { }
    }

    private sealed class InMemoryMappingSessionRepo(Robot robot, MapArea area) : IMappingSessionRepository
    {
        public List<MappingSession> Sessions { get; } = [];
        public List<RobotCommand> Commands { get; } = [];
        public Task LockStartRequestAsync(Guid a, Guid r, CancellationToken ct) => Task.CompletedTask;
        public Task LockRobotAsync(Guid id, CancellationToken ct) => Task.CompletedTask;
        public Task<MappingSession?> FindByRequestAsync(Guid a, Guid r, CancellationToken ct) => Task.FromResult<MappingSession?>(null);
        public Task<Robot?> ReadPhysicalRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<Robot?>(robot.Id == id ? robot : null);
        public Task<Robot?> FindPhysicalRobotByCodeAsync(string code, CancellationToken ct) => Task.FromResult<Robot?>(robot.RobotCode == code ? robot : null);
        public Task<string?> FindEffectiveReservationTourNameAsync(Guid id, DateTimeOffset now, CancellationToken ct) => Task.FromResult<string?>(null);
        public Task<MappingSession?> LockAsync(Guid id, CancellationToken ct) => Task.FromResult(Sessions.FirstOrDefault(s => s.Id == id));
        public Task<MappingSession?> LockActiveForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult(Sessions.FirstOrDefault(s => s.RobotId == id && s.IsActive));
        public Task<MappingSession?> FindActiveForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult(Sessions.FirstOrDefault(s => s.RobotId == id && s.IsActive));
        public Task<MappingSession?> FindActiveForAreaAsync(string key, CancellationToken ct) => Task.FromResult(Sessions.FirstOrDefault(s => s.AreaKey == key && s.IsActive));
        public Task<bool> IsAreaRetiredAsync(string key, CancellationToken ct) => Task.FromResult(false);
        public Task<MappingSession?> ReadAsync(Guid id, CancellationToken ct)
        {
            var s = Sessions.FirstOrDefault(x => x.Id == id);
            if (s is not null) { s.Robot = robot; s.AreaKeyNavigation = area; }
            return Task.FromResult(s);
        }
        public Task<IReadOnlyList<MappingSession>> ListAsync(bool activeOnly, int take, CancellationToken ct) => Task.FromResult<IReadOnlyList<MappingSession>>(Sessions);
        public Task<IReadOnlyList<RobotCommand>> LockOpenPrimaryCommandsAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<RobotCommand>>(Commands.Where(c => c.RobotId == id && c.Kind != RobotCommandKinds.Cancel && c.IsOpen).ToArray());
        public Task<IReadOnlyList<RobotCommand>> ListOpenPrimaryCommandsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<RobotCommand>>([]);
        public Task<IReadOnlyDictionary<Guid, string>> ListEffectiveReservationTourNamesAsync(DateTimeOffset now, CancellationToken ct) => Task.FromResult<IReadOnlyDictionary<Guid, string>>(new Dictionary<Guid, string>());
        public Task<bool> HasOpenMappingCommandAsync(Guid id, CancellationToken ct) => Task.FromResult(Commands.Any(c => c.IsOpen && RobotCommandKinds.IsMapping(c.Kind)));
        public Task<RobotCommand?> FindCommandAsync(Guid id, CancellationToken ct) => Task.FromResult(Commands.FirstOrDefault(c => c.Id == id));
        public Task<IReadOnlyList<RobotCommand>> ListSessionCommandsAsync(Guid id, CancellationToken ct) => Task.FromResult<IReadOnlyList<RobotCommand>>(Commands.Where(c => c.MappingSessionId == id).ToArray());
        public Task FlushAsync(CancellationToken ct) => Task.CompletedTask;
        public Task TouchPreviewAsync(Guid id, DateTimeOffset at, CancellationToken ct) => Task.CompletedTask;
        public void Add(MappingSession s) => Sessions.Add(s);
        public void Add(RobotCommand c) => Commands.Add(c);
        public void AddAuditLog(AuditLog l) { }
    }

    private sealed class StubPoiCheckRunRepo(Robot robot) : IPoiCheckRunRepository
    {
        public bool HasOpenPoiRun { get; set; }
        public List<RobotCommand> Commands { get; } = [];
        public Task<Robot?> LockPhysicalRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<Robot?>(robot.Id == id ? robot : null);
        public Task<bool> HasActiveMappingSessionAsync(Guid id, CancellationToken ct) => Task.FromResult(false);
        public Task<bool> HasOpenPrimaryCommandAsync(Guid id, CancellationToken ct) => Task.FromResult(Commands.Any(c => c.IsOpen && c.Kind != RobotCommandKinds.Cancel));
        public Task<bool> HasOpenPoiCheckRunAsync(Guid id, CancellationToken ct) => Task.FromResult(HasOpenPoiRun);
        public Task<RobotCommand?> FindOpenNavCommandAsync(Guid id, CancellationToken ct) => Task.FromResult(Commands.FirstOrDefault(c => c.Purpose == RobotCommandPurposes.Nav && c.IsOpen));
        public Task<RobotCommand?> LockOpenNavCommandAsync(Guid id, CancellationToken ct) => Task.FromResult(Commands.FirstOrDefault(c => c.Purpose == RobotCommandPurposes.Nav && c.IsOpen));
        public Task<RobotCommand?> FindOpenPoiCheckGoToAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> LockOpenPoiCheckGoToAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> FindOpenPoiCheckCancelForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> LockOpenPoiCheckCancelForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> LockOpenPoiCheckCancelAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<PoiCheckRun?> FindByIdAsync(Guid id, CancellationToken ct) => Task.FromResult<PoiCheckRun?>(null);
        public Task<PoiCheckRun?> LockByIdAsync(Guid id, CancellationToken ct) => Task.FromResult<PoiCheckRun?>(null);
        public Task<PoiCheckRun?> LockByCommandIdAsync(Guid id, CancellationToken ct) => Task.FromResult<PoiCheckRun?>(null);
        public Task<IReadOnlyList<PoiCheckRun>> ListByPoiRevisionAsync(Guid id, CancellationToken ct) => Task.FromResult<IReadOnlyList<PoiCheckRun>>([]);
        public Task<IReadOnlySet<Guid>> ListOpenPoiCheckRunRobotIdsAsync(CancellationToken ct) => Task.FromResult<IReadOnlySet<Guid>>(new HashSet<Guid>());
        public Task<int> CountFailedOrDeviatedByPoiRevisionAsync(Guid id, CancellationToken ct) => Task.FromResult(0);
        public Task<bool> IsLatestPoiRevisionAsync(Guid p, Guid r, CancellationToken ct) => Task.FromResult(false);
        public Task<PoiProposalRevision?> FindPoiRevisionWithDetailsAsync(Guid poiRevisionId, CancellationToken ct) => Task.FromResult<PoiProposalRevision?>(null);
        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<Robot>>([robot]);
        public Task FlushAsync(CancellationToken ct) => Task.CompletedTask;
        public void Add(PoiCheckRun r) { }
        public void Add(RobotCommand c) => Commands.Add(c);
        public void Add(PoiVerificationRecord v) { }
        public List<AuditLog> Audits { get; } = [];
        public void AddAuditLog(AuditLog l) => Audits.Add(l);
    }

    private sealed class StubRouteTestRepo : IRouteRobotTestRepository
    {
        public bool HasOpenRun { get; set; }
        public Task<bool> HasOpenRunForRobotAsync(Guid robotId, CancellationToken ct) => Task.FromResult(HasOpenRun);
        public Task<RouteRobotTestRun?> FindRunAsync(Guid id, CancellationToken ct) => Task.FromResult<RouteRobotTestRun?>(null);
        public Task<RouteRobotTestRun?> LockRunAsync(Guid id, CancellationToken ct) => Task.FromResult<RouteRobotTestRun?>(null);
        public Task<RouteRobotTestRun?> LockRunByCommandIdAsync(Guid id, CancellationToken ct) => Task.FromResult<RouteRobotTestRun?>(null);
        public Task<IReadOnlyList<RouteRobotTestRun>> ListRunsForRevisionAsync(Guid id, CancellationToken ct) => Task.FromResult<IReadOnlyList<RouteRobotTestRun>>([]);
        public Task<IReadOnlyList<RouteRobotTestLeg>> ListLegsAsync(Guid id, CancellationToken ct) => Task.FromResult<IReadOnlyList<RouteRobotTestLeg>>([]);
        public Task<RouteRobotTestLeg?> LockLegAsync(Guid id, CancellationToken ct) => Task.FromResult<RouteRobotTestLeg?>(null);
        public Task<RobotCommand?> FindOpenGoToAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> LockOpenGoToAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> LockOpenCancelForRobotAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<RobotCommand?> LockOpenCancelAsync(Guid id, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<IReadOnlyList<Guid>> ListOpenRunIdsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<Guid>>([]);
        public Task<IReadOnlyList<RobotLegEvidence>> ListLegEvidenceAsync(Guid id, CancellationToken ct) => Task.FromResult<IReadOnlyList<RobotLegEvidence>>([]);
        public Task<int> CountFailedRunsAsync(Guid id, CancellationToken ct) => Task.FromResult(0);
        public Task<RobotCommand?> FindOpenCancelForRobotAsync(Guid robotId, CancellationToken ct) => Task.FromResult<RobotCommand?>(null);
        public Task<Guid?> FindLastArrivedTourStopAsync(Guid tourId, Guid exceptCommandId, CancellationToken ct) => Task.FromResult<Guid?>(null);
        public Task<IReadOnlyList<RobotLegEvidenceCount>> CountLegEvidenceAsync(Guid mapVersionId, IReadOnlyCollection<string> nodes, CancellationToken ct) => Task.FromResult<IReadOnlyList<RobotLegEvidenceCount>>([]);
        public Task FlushAsync(CancellationToken ct) => Task.CompletedTask;
        public void Add(RouteRobotTestRun r) { }
        public void Add(RouteRobotTestLeg l) { }
        public void Add(RobotLegEvidence e) { }
        public void Add(RobotCommand c) { }
        public void AddAuditLog(AuditLog l) { }
    }
}
