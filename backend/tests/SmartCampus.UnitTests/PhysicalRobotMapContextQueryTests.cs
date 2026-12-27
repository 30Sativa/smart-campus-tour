using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Domain.Entities;
using SmartCampus.UnitTests.Support;

namespace SmartCampus.UnitTests;

public sealed class PhysicalRobotMapContextQueryTests
{
    [Fact]
    public async Task List_query_returns_configured_context_and_latest_deployed_map_metadata_without_other_settings()
    {
        var area = new MapArea { AreaKey = "area", DisplayName = "Area" };
        var assignedVersion = new MapVersion { Id = Guid.NewGuid(), AreaKey = "area", AreaKeyNavigation = area, VersionNumber = 3, MapKey = "area-v3", FrameId = "map_v3" };
        var assignedBy = new User { Id = Guid.NewGuid(), FullName = "Technical" };
        var configured = new Robot { Id = Guid.NewGuid(), RobotCode = "amr-configured", SourceType = "PHYSICAL", RowVersion = new byte[8], AssignedMapVersionId = assignedVersion.Id, AssignedMapVersion = assignedVersion, MapAssignedAt = DateTimeOffset.UtcNow, MapAssignedByUser = assignedBy };
        var unconfigured = new Robot { Id = Guid.NewGuid(), RobotCode = "amr-unconfigured", SourceType = "PHYSICAL", RowVersion = new byte[8] };
        var failed = new Robot { Id = Guid.NewGuid(), RobotCode = "amr-failed", SourceType = "PHYSICAL", RowVersion = new byte[8] };
        var deployedMap = new MapVersion { MapKey = "area-v2", FrameId = "map_v2" };
        var latest = new MapDeploymentCheck { RobotId = configured.Id, MapVersion = deployedMap, LocalizationPassed = true, DisplayPassed = true };
        var failedLatest = new MapDeploymentCheck { RobotId = failed.Id, MapVersion = deployedMap, LocalizationPassed = false, DisplayPassed = true };
        var repository = new RobotRepository([configured, unconfigured, failed], [latest, failedLatest]);
        var handler = FleetHandlers.RobotList(repository, new EmptyTelemetryStore(), TimeProvider.System);

        var result = await handler.Handle(new ListPhysicalRobotsQuery(), default);
        var configuredView = Assert.Single(result, robot => robot.RobotCode == configured.RobotCode);
        var unconfiguredView = Assert.Single(result, robot => robot.RobotCode == unconfigured.RobotCode);
        var failedView = Assert.Single(result, robot => robot.RobotCode == failed.RobotCode);

        Assert.Equal(assignedVersion.Id, configuredView.AssignedMapVersionId);
        Assert.Equal("Area", configuredView.AssignedAreaName);
        Assert.Equal(3, configuredView.AssignedVersionNumber);
        Assert.Equal("area-v3", configuredView.AssignedMapKey);
        Assert.Equal("map_v3", configuredView.AssignedFrameId);
        Assert.Equal("Technical", configuredView.MapAssignedByName);
        Assert.NotNull(configuredView.MapAssignedAt);
        Assert.Equal("area-v2", configuredView.LatestDeployedMapKey);
        Assert.Equal("map_v2", configuredView.LatestDeployedFrameId);
        Assert.True(configuredView.LatestDeploymentPassed);
        Assert.Null(unconfiguredView.AssignedMapVersionId);
        Assert.Null(unconfiguredView.AssignedMapKey);
        Assert.Null(unconfiguredView.AssignedFrameId);
        Assert.Null(unconfiguredView.LatestDeployedMapKey);
        Assert.Null(unconfiguredView.LatestDeployedFrameId);
        Assert.Null(unconfiguredView.LatestDeploymentPassed);
        Assert.Equal("area-v2", failedView.LatestDeployedMapKey);
        Assert.Equal("map_v2", failedView.LatestDeployedFrameId);
        Assert.False(failedView.LatestDeploymentPassed);
    }

    /// <summary>
    /// A route test closes one GoTo and opens the next in one transaction, and the list reads without locks, so it can see both.
    /// </summary>
    [Fact]
    public async Task List_query_survives_two_open_commands_of_one_robot_and_shows_the_newer()
    {
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "amr-driving", SourceType = "PHYSICAL", RowVersion = new byte[8] };
        var now = DateTimeOffset.UtcNow;
        var commands = new InMemoryRobotCommands(
            RobotCommand.LoadMap(robot.Id, Guid.NewGuid(), "area-v2", "map", null, now, null),
            RobotCommand.RunGoTo(RobotCommandPurposes.RouteTest, robot.Id, "area-v2", "map", 1m, 2m, 0m, now.AddMinutes(-1), now.AddMinutes(1), Guid.NewGuid()));
        var handler = FleetHandlers.RobotList(new RobotRepository([robot], []), new EmptyTelemetryStore(), TimeProvider.System, commands: commands);

        var view = Assert.Single(await handler.Handle(new ListPhysicalRobotsQuery(), default));
        Assert.Equal("LOADING", view.MapLoad!.State);
    }

    [Fact]
    public async Task List_query_returns_inspection_flag_and_holding_tour_so_release_can_be_offered()
    {
        var tour = new Tour { Id = Guid.NewGuid(), Name = "Tour sáng", State = "CANCELLED" };
        var held = new Robot { Id = Guid.NewGuid(), RobotCode = "amr-held", SourceType = "PHYSICAL", RowVersion = new byte[8],
            NeedsInspection = true, CurrentTourId = tour.Id, CurrentTour = tour };
        var free = new Robot { Id = Guid.NewGuid(), RobotCode = "amr-free", SourceType = "PHYSICAL", RowVersion = new byte[8] };
        var handler = FleetHandlers.RobotList(new RobotRepository([held, free], []), new EmptyTelemetryStore(), TimeProvider.System);

        var result = await handler.Handle(new ListPhysicalRobotsQuery(), default);
        var heldView = Assert.Single(result, robot => robot.RobotCode == held.RobotCode);
        var freeView = Assert.Single(result, robot => robot.RobotCode == free.RobotCode);

        Assert.True(heldView.NeedsInspection);
        Assert.Equal(tour.Id, heldView.CurrentTourId);
        Assert.Equal("Tour sáng", heldView.CurrentTourName);
        Assert.Equal("CANCELLED", heldView.CurrentTourState);
        Assert.False(freeView.NeedsInspection);
        Assert.Null(freeView.CurrentTourId);
        Assert.Null(freeView.CurrentTourName);
        Assert.Null(freeView.CurrentTourState);
    }

    [Fact]
    public async Task List_query_returns_the_map_of_the_newest_accepted_report_and_never_a_refused_one()
    {
        var area = new MapArea { AreaKey = "betea", DisplayName = "Betea" };
        var assigned = new MapVersion { Id = Guid.NewGuid(), AreaKey = "betea", AreaKeyNavigation = area, VersionNumber = 2, MapKey = "betea-v2", FrameId = "map" };
        var now = DateTimeOffset.UtcNow;
        Robot Robot(string code) => new()
        {
            Id = Guid.NewGuid(), RobotCode = code, SourceType = "PHYSICAL", RowVersion = new byte[8], FirstAcceptedSyncAt = now.AddDays(-1),
            FirstAcceptedMapKey = "tang-1-khu-1-v1", FirstAcceptedFrameId = "map",
            AssignedMapVersionId = assigned.Id, AssignedMapVersion = assigned, MapAssignedAt = now.AddMinutes(-5),
        };
        var reporting = Robot("amr_01");
        var refused = Robot("amr_02");
        var silent = Robot("amr_03");
        var store = new FixedTelemetryStore(
            [Snapshot("amr_01", "betea-v2", "map", now.AddSeconds(-1))],
            new Dictionary<string, FleetRejectedReport>
            {
                ["amr_02"] = new FleetRejectedReport("tang-1-khu-1-v1", "map", now.AddSeconds(-1)),
            });
        var handler = FleetHandlers.RobotList(new RobotRepository([reporting, refused, silent], []), store, TimeProvider.System);

        var result = await handler.Handle(new ListPhysicalRobotsQuery(), default);
        var reportingView = Assert.Single(result, robot => robot.RobotCode == "amr_01");
        var refusedView = Assert.Single(result, robot => robot.RobotCode == "amr_02");
        var silentView = Assert.Single(result, robot => robot.RobotCode == "amr_03");

        Assert.Equal("betea-v2", reportingView.LatestReportMapKey);
        Assert.Equal("map", reportingView.LatestReportFrameId);
        // Refused for the wrong map and nothing accepted: no current map is claimed, the refusal is reported on its own.
        Assert.Equal(FleetConnectionStatus.WrongMap, refusedView.ConnectionStatus);
        Assert.Null(refusedView.LatestReportMapKey);
        Assert.Null(refusedView.LatestReportFrameId);
        Assert.Equal("tang-1-khu-1-v1", refusedView.LastRejectedReport?.MapKey);
        // The first accepted map stays in the response (and the database), but is not the latest report.
        Assert.Equal("tang-1-khu-1-v1", refusedView.FirstAcceptedMapKey);
        Assert.Null(silentView.LatestReportMapKey);
        Assert.Null(silentView.LatestReportFrameId);
    }

    [Fact]
    public async Task List_query_counts_a_report_after_load_only_once_it_carries_a_position()
    {
        var area = new MapArea { AreaKey = "betea", DisplayName = "Betea" };
        var sha = new byte[32];
        var assigned = new MapVersion { Id = Guid.NewGuid(), AreaKey = "betea", AreaKeyNavigation = area, VersionNumber = 2, MapKey = "betea-v2",
            FrameId = "map", PackageSha256 = sha };
        var now = DateTimeOffset.UtcNow;
        var robot = new Robot
        {
            Id = Guid.NewGuid(), RobotCode = "amr_02", SourceType = "PHYSICAL", RowVersion = new byte[8], FirstAcceptedSyncAt = now.AddDays(-1),
            AssignedMapVersionId = assigned.Id, AssignedMapVersion = assigned, MapAssignedAt = now.AddMinutes(-5), NavActive = true,
            RobotMapLoad = new RobotMapLoad { LoadedMapVersionId = assigned.Id, LoadedPackageSha256 = sha, MapLoadedAt = now.AddMinutes(-4) }
        };
        var withoutPose = Snapshot("amr_02", "betea-v2", "map", now.AddSeconds(-1));
        var withPose = withoutPose with { Report = withoutPose.Report with { Pose = new FleetPose(1, 2, 0, now.AddSeconds(-1)) } };

        foreach (var (snapshot, expected) in new[] { (withoutPose, false), (withPose, true) })
        {
            var store = new FixedTelemetryStore([snapshot], new Dictionary<string, FleetRejectedReport>());
            var view = Assert.Single(await FleetHandlers.RobotList(new RobotRepository([robot], []), store, TimeProvider.System)
                .Handle(new ListPhysicalRobotsQuery(), default));
            Assert.True(view.NavActive);
            Assert.True(view.MapLoad!.MatchesAssignedMap);
            Assert.Equal(expected, view.MapLoad.ReportingAfterLoad);
        }
    }

    private static FleetTelemetrySnapshot Snapshot(string robotCode, string mapKey, string frameId, DateTimeOffset receivedAt) =>
        new(new FleetRobotIdentity(robotCode, "PHYSICAL", null, false, mapKey, frameId),
            new FleetTelemetryReport(robotCode, Guid.NewGuid(), 1, receivedAt, mapKey, frameId, null, "UNKNOWN", null, null, null, null, null),
            receivedAt);

    private sealed class FixedTelemetryStore(IReadOnlyList<FleetTelemetrySnapshot> latest, IReadOnlyDictionary<string, FleetRejectedReport> rejected)
        : IFleetTelemetryStore
    {
        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => latest;
        public void RecordRejected(string robotCode, FleetRejectedReport report) => throw new NotSupportedException();
        public FleetRejectedReport? GetLatestRejected(string robotCode) => rejected.GetValueOrDefault(robotCode);
    }

    private sealed class RobotRepository(IReadOnlyList<Robot> robots, IReadOnlyList<MapDeploymentCheck> latest) : IPhysicalRobotRepository
    {
        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsAsync(CancellationToken cancellationToken) => Task.FromResult(robots);
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksAsync(CancellationToken cancellationToken) => Task.FromResult(latest);
        public Task<IReadOnlyList<UpcomingTourTarget>> ListUpcomingTourTargetsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<UpcomingTourTarget>>([]);
        public Task<Robot?> LockPhysicalRobotAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<string>> ListRobotCodesAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<bool> TryInsertRegisteredRobotAsync(Robot robot, AuditLog auditLog, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
    }

    private sealed class EmptyTelemetryStore : IFleetTelemetryStore
    {
        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => [];
        public void RecordRejected(string robotCode, FleetRejectedReport report) => throw new NotSupportedException();
        public FleetRejectedReport? GetLatestRejected(string robotCode) => null;
    }
}
