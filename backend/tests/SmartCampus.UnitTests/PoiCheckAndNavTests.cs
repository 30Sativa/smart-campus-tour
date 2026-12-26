using FluentValidation;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.Commands.ConfirmPoiCheckCamera;
using SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;
using SmartCampus.Application.Features.MapPoi.Commands.StartPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class PoiCheckAndNavTests
{
    // The boundary tests below were written for 0.5 m; the server default is 0.7 m since ADR-0098 (RouteRobotTestRunTests).
    private static readonly FleetCommandSettings DefaultSettings = new(arrivalToleranceMeters: 0.5);

    [Fact]
    public void PoiArrivalEvaluator_MapMismatch_WhenFrameIdNotMap_DoesNotCompareCoordinates()
    {
        var mapId = Guid.NewGuid();
        var eval = PoiArrivalEvaluator.Evaluate(mapId, 1.0, 2.0, 0.0,
            1.0, 2.0, 0.0, "odom", mapId, DefaultSettings);

        Assert.False(eval.IsMapMatch);
        Assert.False(eval.IsWithinTolerance);
        Assert.Equal(PoiArrivalEvaluator.MapMismatchCode, eval.FailureCode);
        Assert.Null(eval.DistanceErrorM);
        Assert.Null(eval.YawErrorDeg);
    }

    [Fact]
    public void PoiArrivalEvaluator_MapMismatch_WhenMapVersionIdDiffers_DoesNotCompareCoordinates()
    {
        var eval = PoiArrivalEvaluator.Evaluate(Guid.NewGuid(), 1.0, 2.0, 0.0,
            1.0, 2.0, 0.0, "map", Guid.NewGuid(), DefaultSettings);

        Assert.False(eval.IsMapMatch);
        Assert.False(eval.IsWithinTolerance);
        Assert.Equal(PoiArrivalEvaluator.MapMismatchCode, eval.FailureCode);
        Assert.Null(eval.DistanceErrorM);
        Assert.Null(eval.YawErrorDeg);
    }

    [Fact]
    public void PoiArrivalEvaluator_ToleranceBoundaries_Uses05MetersAnd180DegreesDefault_AndRespectsCustomYawLimit()
    {
        var mapId = Guid.NewGuid();
        // Default settings (0.5m, 180 deg): any heading within 0.5m is accepted and YawErrorDeg is recorded.
        var atBoundary = PoiArrivalEvaluator.Evaluate(mapId, 1.0, 2.0, 0.0,
            1.5, 2.0, 175.0, "map", mapId, DefaultSettings);
        Assert.True(atBoundary.IsMapMatch);
        Assert.True(atBoundary.IsWithinTolerance);
        Assert.Equal(0.5, atBoundary.DistanceErrorM!.Value, 6);
        Assert.Equal(175.0, atBoundary.YawErrorDeg!.Value, 6);

        // Just beyond distance boundary: 0.501m
        var overDist = PoiArrivalEvaluator.Evaluate(mapId, 1.0, 2.0, 0.0,
            1.501, 2.0, 0.0, "map", mapId, DefaultSettings);
        Assert.True(overDist.IsMapMatch);
        Assert.False(overDist.IsWithinTolerance);
        Assert.Equal(PoiArrivalEvaluator.PoseDeviationCode, overDist.FailureCode);

        // Strict custom yaw tolerance (20 deg) rejects 20.1 deg
        var strictYaw = new FleetCommandSettings(arrivalToleranceMeters: 0.5, arrivalToleranceDegrees: 20.0);
        var overYaw = PoiArrivalEvaluator.Evaluate(mapId, 1.0, 2.0, 0.0,
            1.0, 2.0, 20.1, "map", mapId, strictYaw);
        Assert.True(overYaw.IsMapMatch);
        Assert.False(overYaw.IsWithinTolerance);
        Assert.Equal(PoiArrivalEvaluator.PoseDeviationCode, overYaw.FailureCode);
        Assert.Equal("Sai số vị trí 0,00 m (ngưỡng 0,50 m)", overYaw.FailureMessage);
    }

    [Fact]
    public void PoiArrivalEvaluator_Deviated_ReasonNamesMeasuredMetresAndDegrees_YawOnlyRecordedAt180()
    {
        var mapId = Guid.NewGuid();
        // 0.18 m and 37° pass under the default 0.5 m / 180° (heading recorded, not checked: ADR-0095).
        var passes = PoiArrivalEvaluator.Evaluate(mapId, 0.0, 0.0, 0.0, 0.18, 0.0, 37.0, "map", mapId, DefaultSettings);
        Assert.True(passes.IsWithinTolerance);
        Assert.Equal(37.0, passes.YawErrorDeg!.Value, 6);

        var deviated = PoiArrivalEvaluator.Evaluate(mapId, 0.0, 0.0, 0.0, 0.62, 0.0, 37.0, "map", mapId, DefaultSettings);
        Assert.False(deviated.IsWithinTolerance);
        Assert.Equal("Sai số vị trí 0,62 m (ngưỡng 0,50 m)", deviated.FailureMessage);
        Assert.DoesNotContain("°", deviated.FailureMessage);
        Assert.DoesNotContain("góc", deviated.FailureMessage);

        var fieldMessage = PoiArrivalEvaluator.DeviationMessage(0.28, 74.2, new FleetCommandSettings());
        Assert.Equal("Sai số vị trí 0,28 m (ngưỡng 0,70 m)", fieldMessage);
        Assert.DoesNotContain("°", fieldMessage);
        Assert.DoesNotContain("góc", fieldMessage);
    }

    [Theory]
    [InlineData(37.0)]
    [InlineData(170.0)]
    [InlineData(-170.0)]
    [InlineData(180.0)]
    public void PoiArrivalEvaluator_At180Degrees_018MetresIsNeverDeviated_WhateverTheYaw(double arrivedYawDeg)
    {
        // Update 2026-12-10: the head camera pans ±170°, so the body heading is recorded but never judged.
        var mapId = Guid.NewGuid();
        foreach (var settings in new[] { FieldTolerance, new FleetCommandSettings(arrivalToleranceMeters: 0.5, arrivalToleranceDegrees: 180.0) })
        {
            Assert.Equal(180.0, settings.ArrivalToleranceDegrees);
            var eval = PoiArrivalEvaluator.Evaluate(mapId, 0.0, 0.0, 0.0, 0.18, 0.0, arrivedYawDeg, "map", mapId, settings);
            Assert.True(eval.IsWithinTolerance);
            Assert.Null(eval.FailureCode);
            Assert.Equal(0.18, eval.DistanceErrorM!.Value, 6);
            Assert.Equal(Math.Abs(arrivedYawDeg), eval.YawErrorDeg!.Value, 6);
        }

        // Beyond the shared 0.7 m the reason names metres alone.
        var deviated = PoiArrivalEvaluator.Evaluate(mapId, 0.0, 0.0, 0.0, 0.75, 0.0, arrivedYawDeg, "map", mapId, FieldTolerance);
        Assert.False(deviated.IsWithinTolerance);
        Assert.EndsWith("(ngưỡng 0,70 m)", deviated.FailureMessage);
    }

    [Theory]
    [InlineData(179.0, -179.0, 2.0)]
    [InlineData(-179.0, 179.0, 2.0)]
    [InlineData(180.0, -180.0, 0.0)]
    [InlineData(0.0, 180.0, 180.0)]
    [InlineData(-170.0, 175.0, 15.0)]
    public void PoiArrivalEvaluator_WrappedAngleErrorDeg_HandlesWraparound(double targetDeg, double actualDeg, double expectedError)
    {
        var actual = PoiArrivalEvaluator.WrappedAngleErrorDeg(actualDeg, targetDeg);
        Assert.Equal(expectedError, actual, 6);
    }

    [Fact]
    public async Task SetRobotNav_EnforcesConflictCodes_AndQueuesCommands()
    {
        var repo = new FakePoiCheckRunRepository();
        var notifier = new FakeNotifier();
        var clock = new FixedClock(new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero));
        var handler = new SetRobotNavCommandHandler(repo, clock, notifier);
        var mapId = Guid.NewGuid();
        var robot = MakeRobot(mapId, loadedMapId: null);
        repo.Robots.Add(robot);

        // NAV_NO_MAP
        var exNoMap = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SetRobotNavCommand(robot.Id, Guid.NewGuid(), true), CancellationToken.None));
        Assert.Equal("NAV_NO_MAP", exNoMap.Code);

        // NAV_MAPPING
        robot.RobotMapLoad = new RobotMapLoad { RobotId = robot.Id, LoadedMapVersionId = mapId };
        repo.ActiveMappingRobots.Add(robot.Id);
        var exMapping = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SetRobotNavCommand(robot.Id, Guid.NewGuid(), true), CancellationToken.None));
        Assert.Equal("NAV_MAPPING", exMapping.Code);

        // NAV_BUSY
        repo.ActiveMappingRobots.Remove(robot.Id);
        repo.OpenPrimaryRobots.Add(robot.Id);
        var exBusy = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SetRobotNavCommand(robot.Id, Guid.NewGuid(), true), CancellationToken.None));
        Assert.Equal("NAV_BUSY", exBusy.Code);

        // Success StartNav
        repo.OpenPrimaryRobots.Remove(robot.Id);
        var res = await handler.Handle(new SetRobotNavCommand(robot.Id, Guid.NewGuid(), true), CancellationToken.None);
        Assert.Equal(RobotCommandKinds.StartNav, res.Kind);
        Assert.Equal(RobotCommandStates.Pending, res.State);
        Assert.Single(repo.Commands);
        Assert.Contains(notifier.NavUpdates, u => u.RobotId == robot.Id && u.OpenNavCommandKind == RobotCommandKinds.StartNav);
    }

    private sealed class LatestTelemetryStore : IFleetTelemetryStore
    {
        public IReadOnlyList<FleetTelemetrySnapshot> Latest { get; set; } = [];
        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => Latest;
        public void RecordRejected(string robotCode, FleetRejectedReport report) => throw new NotSupportedException();
        public FleetRejectedReport? GetLatestRejected(string robotCode) => null;
    }

    [Fact]
    public async Task StartPoiCheckRun_Enforces409Codes_AndStartsQueuedRun()
    {
        var repo = new FakePoiCheckRunRepository();
        var notifier = new FakeNotifier();
        var clock = new FixedClock(new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero));
        var handler = new StartPoiCheckRunCommandHandler(repo, DefaultSettings, clock, notifier);

        var mapId = Guid.NewGuid();
        var rev = MakeRevision(mapId, "Cổng chính", 3, submitted: false);
        repo.Revisions.Add(rev);

        // POI_NOT_PENDING
        var exNotPending = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new StartPoiCheckRunCommand(rev.Id, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal("POI_NOT_PENDING", exNotPending.Code);

        // NO_READY_ROBOT (message includes map area name & version number)
        rev.PoiProposalSubmission = new PoiProposalSubmission { Id = Guid.NewGuid(), ProposalRevisionId = rev.Id };
        var exNoRobot = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new StartPoiCheckRunCommand(rev.Id, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal("NO_READY_ROBOT", exNoRobot.Code);
        Assert.Contains("Cổng chính", exNoRobot.Message);
        Assert.Contains("3", exNoRobot.Message);

        // NAV_OFF
        var robot = MakeRobot(mapId, loadedMapId: mapId, navActive: false);
        repo.Robots.Add(robot);
        var exNavOff = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new StartPoiCheckRunCommand(rev.Id, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal("NAV_OFF", exNavOff.Code);

        // ROBOT_BUSY
        robot.NavActive = true;
        repo.OpenPoiCheckRobots.Add(robot.Id);
        var exBusy = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new StartPoiCheckRunCommand(rev.Id, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal("ROBOT_BUSY", exBusy.Code);

        // NOT_LOCALIZED: Nav2 runs but the robot has no position on the map yet
        repo.OpenPoiCheckRobots.Remove(robot.Id);
        var telemetry = new LatestTelemetryStore();
        var withTelemetry = new StartPoiCheckRunCommandHandler(repo, DefaultSettings, clock, notifier, telemetry: telemetry);
        void Report(FleetPose? pose, bool? localized) => telemetry.Latest = [new FleetTelemetrySnapshot(
            new FleetRobotIdentity(robot.RobotCode, "PHYSICAL", robot.DisplayName, false, "map-1", "map"),
            new FleetTelemetryReport(robot.RobotCode, Guid.NewGuid(), 1, clock.GetUtcNow(), "map-1", "map", pose, "IDLE", null, localized,
                localized, null, null, NavActive: true), clock.GetUtcNow())];
        foreach (var localized in new bool?[] { null, false })
        {
            Report(null, localized);
            var exNoPose = await Assert.ThrowsAsync<ConflictException>(() =>
                withTelemetry.Handle(new StartPoiCheckRunCommand(rev.Id, Guid.NewGuid()), CancellationToken.None));
            Assert.Equal("NOT_LOCALIZED", exNoPose.Code);
            Assert.Contains(robot.RobotCode, exNoPose.Message);
        }
        Assert.Empty(repo.Commands);

        // Success
        Report(new FleetPose(1, 2, 0, clock.GetUtcNow()), true);
        var run = await withTelemetry.Handle(new StartPoiCheckRunCommand(rev.Id, Guid.NewGuid()), CancellationToken.None);
        Assert.Equal(PoiCheckRunStatuses.Queued, run.Status);
        Assert.Null(run.Result);
        Assert.Single(repo.Runs);
        Assert.Single(repo.Commands);
        Assert.Equal(RobotCommandPurposes.PoiCheck, repo.Commands[0].Purpose);
        Assert.Equal(RobotCommandKinds.GoTo, repo.Commands[0].Kind);
    }

    [Fact]
    public async Task ConfirmCamera_OnlyAllowedWhenArrived_AndHandlesTrueAndFalse()
    {
        var (repo, verifications, handler, rev, robot, clock) = ConfirmFixture();
        var starter = Guid.NewGuid();
        var run = AddRun(repo, rev, robot, starter, PoiCheckRunStatuses.Running, clock);

        // 409 RUN_NOT_ARRIVED
        var exNotArrived = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new ConfirmPoiCheckCameraCommand(run.Id, starter, true, null, OnSitePhoto(starter)), CancellationToken.None));
        Assert.Equal("RUN_NOT_ARRIVED", exNotArrived.Code);

        // confirmed: false -> FAIL ON_SITE_REJECTED, no PoiVerificationRecord inserted
        run.Status = PoiCheckRunStatuses.Arrived;
        var rejected = await handler.Handle(new ConfirmPoiCheckCameraCommand(run.Id, starter, false, "Góc camera lệch"), CancellationToken.None);
        Assert.Equal(PoiCheckRunResults.Fail, rejected.Result);
        Assert.Equal(PoiCheckRunCodes.OnSiteRejected, rejected.FailureCode);
        Assert.Empty(verifications.Records);

        // confirmed: true with the starter's photo on a fresh Arrived run -> PASS + PoiVerificationRecord(ROBOT_RUN) with the photo
        var run2 = AddRun(repo, rev, robot, starter, PoiCheckRunStatuses.Arrived, clock);
        var photo = OnSitePhoto(starter);
        var passed = await handler.Handle(new ConfirmPoiCheckCameraCommand(run2.Id, starter, true, "Rõ nét", photo), CancellationToken.None);
        Assert.Equal(PoiCheckRunResults.Pass, passed.Result);
        Assert.Equal(photo, passed.PhotoRef);
        Assert.Equal(photo, run2.PhotoRef);
        Assert.Equal(starter, run2.CameraConfirmedByUserId);
        Assert.Equal("Rõ nét", run2.CameraNote);
        Assert.Single(verifications.Records);
        Assert.Equal(PoiVerificationMethods.RobotRun, verifications.Records[0].VerificationMethod);
        Assert.Equal("PASS", verifications.Records[0].ResultCode);
        Assert.Equal([photo], TechnicalEvidencePhotos.Read(verifications.Records[0].EvidencePhotoUrlsJson));
    }

    [Fact]
    public async Task ConfirmCamera_ByAnotherUser_Is403StarterOnly_AndChangesNothing()
    {
        var (repo, verifications, handler, rev, robot, clock) = ConfirmFixture();
        var starter = Guid.NewGuid();
        var other = Guid.NewGuid();
        var run = AddRun(repo, rev, robot, starter, PoiCheckRunStatuses.Arrived, clock);

        foreach (var confirmed in new[] { true, false })
        {
            var ex = await Assert.ThrowsAsync<ForbiddenException>(() =>
                handler.Handle(new ConfirmPoiCheckCameraCommand(run.Id, other, confirmed, null, OnSitePhoto(other)), CancellationToken.None));
            Assert.Equal(PoiCheckRunCodes.StarterOnly, ex.Code);
        }

        Assert.Null(run.Result);
        Assert.Null(run.CameraConfirmedAt);
        Assert.Null(run.PhotoRef);
        Assert.Empty(verifications.Records);
    }

    [Fact]
    public async Task ConfirmCamera_OkWithoutPhoto_Is400PhotoRequired_AndChangesNothing()
    {
        var (repo, verifications, handler, rev, robot, clock) = ConfirmFixture();
        var starter = Guid.NewGuid();
        var run = AddRun(repo, rev, robot, starter, PoiCheckRunStatuses.Arrived, clock);

        foreach (var missing in new[] { null, "", "   " })
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(() =>
                handler.Handle(new ConfirmPoiCheckCameraCommand(run.Id, starter, true, "Rõ nét", missing), CancellationToken.None));
            Assert.Contains(ex.Errors, failure => failure.ErrorCode == PoiCheckRunCodes.PhotoRequired);
        }

        // A photo from another account's folder is not the starter's on-site photo.
        await Assert.ThrowsAsync<ValidationException>(() =>
            handler.Handle(new ConfirmPoiCheckCameraCommand(run.Id, starter, true, null, OnSitePhoto(Guid.NewGuid())), CancellationToken.None));

        Assert.Null(run.Result);
        Assert.Null(run.CameraConfirmedAt);
        Assert.Empty(verifications.Records);
    }

    [Fact]
    public async Task ConfirmCamera_NotOkWithoutPhoto_IsFailOnSiteRejected_AndKeepsAnOptionalPhoto()
    {
        var (repo, verifications, handler, rev, robot, clock) = ConfirmFixture();
        var starter = Guid.NewGuid();
        var run = AddRun(repo, rev, robot, starter, PoiCheckRunStatuses.Arrived, clock);

        var rejected = await handler.Handle(new ConfirmPoiCheckCameraCommand(run.Id, starter, false, null), CancellationToken.None);
        Assert.Equal(PoiCheckRunResults.Fail, rejected.Result);
        Assert.Equal(PoiCheckRunCodes.OnSiteRejected, rejected.FailureCode);
        Assert.False(string.IsNullOrWhiteSpace(rejected.FailureMessage));
        Assert.Null(rejected.PhotoRef);
        Assert.Equal(starter, run.CameraConfirmedByUserId);
        Assert.Equal(clock.GetUtcNow(), run.CameraConfirmedAt!.Value);
        Assert.Empty(verifications.Records);

        var run2 = AddRun(repo, rev, robot, starter, PoiCheckRunStatuses.Arrived, clock);
        var photo = OnSitePhoto(starter);
        var withPhoto = await handler.Handle(new ConfirmPoiCheckCameraCommand(run2.Id, starter, false, "Người đứng chắn", photo), CancellationToken.None);
        Assert.Equal(PoiCheckRunCodes.OnSiteRejected, withPhoto.FailureCode);
        Assert.Equal("Người đứng chắn", withPhoto.FailureMessage);
        Assert.Equal(photo, withPhoto.PhotoRef);
        Assert.Empty(verifications.Records);
    }

    [Fact]
    public void PoiCheckRunView_NamesTheStarter()
    {
        var mapId = Guid.NewGuid();
        var robot = MakeRobot(mapId, loadedMapId: mapId, navActive: true);
        var rev = MakeRevision(mapId, "Cổng chính", 1, submitted: true);
        var starter = new User { Id = Guid.NewGuid(), Username = "kythuat", FullName = "Nguyễn Kỹ Thuật" };
        var run = new PoiCheckRun
        {
            Id = Guid.NewGuid(), PoiRevisionId = rev.Id, ProposalId = rev.ProposalId, MapVersionId = mapId,
            PhysicalRobotId = robot.Id, PhysicalRobot = robot, RobotCommandId = Guid.NewGuid(),
            StartedByUserId = starter.Id, StartedByUser = starter, StartedAt = DateTimeOffset.UnixEpoch,
            Status = PoiCheckRunStatuses.Queued
        };

        Assert.Equal("Nguyễn Kỹ Thuật", PoiCheckRunMapper.ToView(run).StartedByName);
        starter.FullName = " ";
        Assert.Equal("kythuat", PoiCheckRunMapper.ToView(run).StartedByName);
    }

    // The 2026-12-10 field tolerance, named so these tests do not follow FleetCommands:ArrivalToleranceMeters defaults.
    private static readonly FleetCommandSettings FieldTolerance = new(arrivalToleranceMeters: 0.7, arrivalToleranceDegrees: 180.0);

    private const string EvidenceCloud = "demo-cloud";
    private static readonly CloudinarySettings Cloudinary = new(EvidenceCloud, "123456789012345", "unit-cloudinary-secret");

    private static string OnSitePhoto(Guid userId) =>
        TechnicalEvidencePhotos.StoredUrl(EvidenceCloud, TechnicalEvidencePhotos.PublicIdFor(userId, Guid.NewGuid()));

    private static (FakePoiCheckRunRepository Repo, FakePoiVerificationRepository Verifications, ConfirmPoiCheckCameraCommandHandler Handler,
        PoiProposalRevision Revision, Robot Robot, FixedClock Clock) ConfirmFixture()
    {
        var repo = new FakePoiCheckRunRepository();
        var verifications = new FakePoiVerificationRepository();
        var clock = new FixedClock(new DateTimeOffset(2026, 12, 10, 12, 5, 0, TimeSpan.Zero));
        var handler = new ConfirmPoiCheckCameraCommandHandler(repo, verifications, Cloudinary, null, new FakeNotifier(), clock);
        var mapId = Guid.NewGuid();
        var rev = MakeRevision(mapId, "Cổng chính", 1, submitted: true);
        var robot = MakeRobot(mapId, loadedMapId: mapId, navActive: true);
        repo.Revisions.Add(rev);
        repo.Robots.Add(robot);
        return (repo, verifications, handler, rev, robot, clock);
    }

    private static PoiCheckRun AddRun(FakePoiCheckRunRepository repo, PoiProposalRevision rev, Robot robot, Guid starter, string status, FixedClock clock)
    {
        var run = new PoiCheckRun
        {
            Id = Guid.NewGuid(),
            PoiRevisionId = rev.Id,
            ProposalId = rev.ProposalId,
            MapVersionId = rev.MapVersionId,
            PhysicalRobotId = robot.Id,
            PhysicalRobot = robot,
            RobotCommandId = Guid.NewGuid(),
            StartedByUserId = starter,
            StartedAt = clock.GetUtcNow().AddMinutes(-1),
            Status = status
        };
        repo.Runs.Add(run);
        return run;
    }

    /// <summary>ADR-0094 update 2026-12-20: redelivery to a restarted bridge's stream never extends the answer window.</summary>
    [Fact]
    public void RedeliveredStartNav_KeepsItsStateAndDeliveryTime_AndStillTimesOutOnTime()
    {
        var t0 = new DateTimeOffset(2026, 12, 20, 17, 35, 52, TimeSpan.Zero);
        var oldStream = Guid.NewGuid();
        var newStream = Guid.NewGuid();
        var startNav = RobotCommand.StartNav(Guid.NewGuid(), t0, Guid.NewGuid());
        startNav.Deliver(oldStream, t0);
        startNav.Accept(t0.AddSeconds(1));

        startNav.Redeliver(newStream);

        Assert.Equal(newStream, startNav.DeliveredStreamId);
        Assert.Equal(t0, startNav.DeliveredAt);
        Assert.Equal(RobotCommandStates.Accepted, startNav.State);
        Assert.True(startNav.IsOpen);
        Assert.Null(RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(329), DefaultSettings));
        Assert.Equal((RobotCommandStates.Failed, RobotCommandTimeouts.NavTimeout),
            (RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(331), DefaultSettings)!.State,
             RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(331), DefaultSettings)!.Reason));
    }

    [Fact]
    public void RobotCommandTimeouts_NavAndStopNav_ReturnExpectedCodes()
    {
        var t0 = new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);
        var startNav = RobotCommand.StartNav(Guid.NewGuid(), t0, Guid.NewGuid());
        Assert.Null(RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(89), DefaultSettings));
        var startTimeout = RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(91), DefaultSettings);
        Assert.NotNull(startTimeout);
        Assert.Equal(RobotCommandStates.Expired, startTimeout.State);
        Assert.Equal(RobotCommandTimeouts.NavTimeout, startTimeout.Reason);

        // Delivered: the robot waits 240 s for Nav2 by itself, the server 90 s longer.
        startNav.Deliver(Guid.NewGuid(), t0);
        Assert.Null(RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(329), DefaultSettings));
        var noAnswer = RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(331), DefaultSettings);
        Assert.Equal((RobotCommandStates.Failed, RobotCommandTimeouts.NavTimeout), (noAnswer!.State, noAnswer.Reason));
        Assert.NotNull(RobotCommandTimeouts.Decide(startNav, null, t0.AddSeconds(191), new FleetCommandSettings(navStartTimeoutSeconds: 100)));

        var stopNav = RobotCommand.StopNav(Guid.NewGuid(), t0, Guid.NewGuid());
        stopNav.Deliver(Guid.NewGuid(), t0.AddSeconds(1));
        var stopTimeout = RobotCommandTimeouts.Decide(stopNav, null, t0.AddSeconds(92), DefaultSettings);
        Assert.NotNull(stopTimeout);
        Assert.Equal(RobotCommandStates.Failed, stopTimeout.State);
        Assert.Equal(RobotCommandTimeouts.NavStopTimeout, stopTimeout.Reason);
    }

    [Fact]
    public async Task CancelPoiCheckRun_Enforces409_AndCancelsQueuedOrRunning()
    {
        var repo = new FakePoiCheckRunRepository();
        var tourRepo = CreateTourManagementRepo(repo);
        var notifier = new FakeNotifier();
        var clock = new FixedClock(new DateTimeOffset(2026, 12, 9, 12, 5, 0, TimeSpan.Zero));
        var handler = new CancelPoiCheckRunCommandHandler(repo, tourRepo, clock, notifier);

        var robot = MakeRobot(Guid.NewGuid(), Guid.NewGuid(), navActive: true);
        var goTo = RobotCommand.PoiCheckGoTo(robot.Id, "m", "map", 1m, 2m, 0m, clock.GetUtcNow().AddMinutes(-1), clock.GetUtcNow().AddMinutes(1), Guid.NewGuid());
        repo.Commands.Add(goTo);

        var run = new PoiCheckRun
        {
            Id = Guid.NewGuid(),
            PoiRevisionId = Guid.NewGuid(),
            ProposalId = Guid.NewGuid(),
            MapVersionId = robot.AssignedMapVersionId!.Value,
            PhysicalRobotId = robot.Id,
            PhysicalRobot = robot,
            RobotCommandId = goTo.Id,
            StartedByUserId = Guid.NewGuid(),
            StartedAt = clock.GetUtcNow().AddMinutes(-1),
            Status = PoiCheckRunStatuses.Queued
        };
        repo.Runs.Add(run);

        var cancelledQueued = await handler.Handle(new CancelPoiCheckRunCommand(run.Id, Guid.NewGuid()), CancellationToken.None);
        Assert.Equal(PoiCheckRunStatuses.Cancelled, cancelledQueued.Status);
        Assert.Equal(PoiCheckRunResults.Fail, cancelledQueued.Result);
        Assert.Equal(RobotCommandStates.Expired, goTo.State);

        // 409 RUN_NOT_ACTIVE when already cancelled
        var exNotActive = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new CancelPoiCheckRunCommand(run.Id, Guid.NewGuid()), CancellationToken.None));
        Assert.Equal("RUN_NOT_ACTIVE", exNotActive.Code);

        // Running (Delivered GoTo) enqueues CancelOfPoiCheck
        var goTo2 = RobotCommand.PoiCheckGoTo(robot.Id, "m", "map", 1m, 2m, 0m, clock.GetUtcNow().AddMinutes(-1), clock.GetUtcNow().AddMinutes(1), Guid.NewGuid());
        goTo2.Deliver(Guid.NewGuid(), clock.GetUtcNow());
        repo.Commands.Add(goTo2);
        var run2 = new PoiCheckRun
        {
            Id = Guid.NewGuid(),
            PoiRevisionId = Guid.NewGuid(),
            ProposalId = Guid.NewGuid(),
            MapVersionId = robot.AssignedMapVersionId!.Value,
            PhysicalRobotId = robot.Id,
            PhysicalRobot = robot,
            RobotCommandId = goTo2.Id,
            StartedByUserId = Guid.NewGuid(),
            StartedAt = clock.GetUtcNow().AddMinutes(-1),
            Status = PoiCheckRunStatuses.Running
        };
        repo.Runs.Add(run2);
        var cancelledRunning = await handler.Handle(new CancelPoiCheckRunCommand(run2.Id, Guid.NewGuid()), CancellationToken.None);
        Assert.Equal(PoiCheckRunStatuses.Cancelled, cancelledRunning.Status);
        Assert.Contains(repo.Commands, c => c.Kind == RobotCommandKinds.Cancel && c.Purpose == RobotCommandPurposes.PoiCheck && c.TargetCommandId == goTo2.Id);
        Assert.Contains(repo.AuditLogs, a => a.Action == "POI_CHECK_RUN_CANCELLED");
    }

    [Fact]
    public async Task SyncFleetTelemetry_SyncsNavActiveTransition_AndNotifiesOnlyOnChange()
    {
        var clock = new FixedClock(new DateTimeOffset(2026, 12, 9, 12, 10, 0, TimeSpan.Zero));
        var robotId = Guid.NewGuid();
        var store = new FakeTelemetryStore();
        var confirmStore = new FakeConnectionStore();
        var navStore = new FakeNavStateStore(robotId, initialNavActive: false);
        var notifier = new FakeNotifier();
        var logger = Microsoft.Extensions.Logging.Abstractions.NullLogger<SyncFleetTelemetryHandler>.Instance;
        var handler = new SyncFleetTelemetryHandler(store, confirmStore, clock, logger, null, navStore, notifier);

        var identity = new FleetRobotIdentity("amr_01", "PHYSICAL", "AMR 01", false, "main_v1", "map");
        var streamId = Guid.NewGuid();
        var reportOn = new FleetTelemetryReport(
            "amr_01", streamId, 1, clock.GetUtcNow(), "main_v1", "map",
            new FleetPose(1, 2, 0, clock.GetUtcNow()), "IDLE", null, true, true, null, null, null, null, null, NavActive: true);

        await handler.Handle(new SyncFleetTelemetry(identity, reportOn, new byte[32], true), CancellationToken.None);
        Assert.True(navStore.NavActive);
        Assert.Single(notifier.NavUpdates);
        Assert.True(notifier.NavUpdates[0].NavActive);

        // Repeat with same NavActive=true -> no second notification
        var reportSame = reportOn with { Seq = 2 };
        await handler.Handle(new SyncFleetTelemetry(identity, reportSame, new byte[32], true), CancellationToken.None);
        Assert.Single(notifier.NavUpdates);
    }

    private static Robot MakeRobot(Guid assignedMapId, Guid? loadedMapId, bool navActive = false) => new()
    {
        Id = Guid.NewGuid(),
        RobotCode = "amr_01",
        SourceType = "PHYSICAL",
        DisplayName = "AMR 01",
        AssignedMapVersionId = assignedMapId,
        NavActive = navActive,
        RobotMapLoad = loadedMapId is { } id ? new RobotMapLoad { RobotId = Guid.NewGuid(), LoadedMapVersionId = id } : null
    };

    private static PoiProposalRevision MakeRevision(Guid mapId, string areaName, int versionNumber, bool submitted)
    {
        var proposalId = Guid.NewGuid();
        var revId = Guid.NewGuid();
        var map = new MapVersion
        {
            Id = mapId,
            AreaKey = "main",
            VersionNumber = versionNumber,
            MapKey = "main_v1",
            FrameId = "map",
            AreaKeyNavigation = new MapArea { AreaKey = "main", DisplayName = areaName }
        };
        var proposal = new PoiProposal { Id = proposalId, CurrentRevision = 1 };
        return new PoiProposalRevision
        {
            Id = revId,
            ProposalId = proposalId,
            RevisionNumber = 1,
            MapVersionId = mapId,
            MapVersion = map,
            Proposal = proposal,
            X = 1.0m,
            Y = 2.0m,
            Yaw = 0.0m,
            NavigationFingerprint = new byte[32],
            PoiProposalSubmission = submitted ? new PoiProposalSubmission { Id = Guid.NewGuid(), ProposalRevisionId = revId } : null
        };
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class FakeNotifier : ITechnicalNavAndPoiCheckNotifier
    {
        public readonly List<(Guid RobotId, bool NavActive, string? OpenNavCommandKind)> NavUpdates = [];
        public readonly List<(Guid RunId, string Status, string? Result)> RunUpdates = [];
        public void RobotNavUpdated(Guid robotId, bool navActive, string? openNavCommandKind) => NavUpdates.Add((robotId, navActive, openNavCommandKind));
        public void PoiCheckRunUpdated(Guid runId, Guid poiRevisionId, Guid proposalId, string status, string? result) => RunUpdates.Add((runId, status, result));
    }

    private static ITourManagementRepository CreateTourManagementRepo(FakePoiCheckRunRepository repo)
    {
        var proxy = System.Reflection.DispatchProxy.Create<ITourManagementRepository, Dispatch>();
        ((Dispatch)(object)proxy).Handler = (method, args) => method.Name switch
        {
            nameof(ITourManagementRepository.LockCommandAsync) => Task.FromResult(repo.Commands.SingleOrDefault(c => c.Id == (Guid)args![0]!)),
            nameof(ITourManagementRepository.FindCommandAsync) => Task.FromResult(repo.Commands.SingleOrDefault(c => c.Id == (Guid)args![0]!)),
            _ => throw new NotSupportedException(method.Name)
        };
        return proxy;
    }

    private class Dispatch : System.Reflection.DispatchProxy
    {
        public Func<System.Reflection.MethodInfo, object?[]?, object?> Handler { get; set; } = null!;
        protected override object? Invoke(System.Reflection.MethodInfo? targetMethod, object?[]? args) => Handler(targetMethod!, args);
    }

    private sealed class FakePoiVerificationRepository : IPoiVerificationRepository
    {
        public readonly List<PoiVerificationRecord> Records = [];
        public Task<PoiVerificationRecord?> FindVerificationRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) => Task.FromResult<PoiVerificationRecord?>(null);
        public Task<PoiVerificationRecord?> FindVerificationAsync(Guid revisionId, CancellationToken cancellationToken) => Task.FromResult(Records.FirstOrDefault(r => r.ProposalRevisionId == revisionId));
        public Task<PoiVerificationRecord?> FindLatestVerificationByFingerprintAsync(Guid proposalId, byte[] fingerprint, CancellationToken cancellationToken) => Task.FromResult<PoiVerificationRecord?>(null);
        public Task<IReadOnlyList<PoiVerificationRecord>> ListVerificationRecordsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<PoiVerificationRecord>>([]);
        public Task<IReadOnlyList<PoiProposalRevision>> ListSubmittedVerificationQueueAsync(Guid? mapVersionId, CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<PoiProposalRevision>>([]);
        public void Add(PoiVerificationRecord verification) => Records.Add(verification);
        public void AddAuditLog(AuditLog auditLog) { }
    }

    private sealed class FakePoiCheckRunRepository : IPoiCheckRunRepository
    {
        public readonly List<Robot> Robots = [];
        public readonly List<PoiProposalRevision> Revisions = [];
        public readonly List<PoiCheckRun> Runs = [];
        public readonly List<RobotCommand> Commands = [];
        public readonly List<AuditLog> AuditLogs = [];
        public readonly HashSet<Guid> ActiveMappingRobots = [];
        public readonly HashSet<Guid> OpenPrimaryRobots = [];
        public readonly HashSet<Guid> OpenPoiCheckRobots = [];

        public Task<Robot?> LockPhysicalRobotAsync(Guid robotId, CancellationToken ct) => Task.FromResult(Robots.SingleOrDefault(r => r.Id == robotId));
        public Task<bool> HasActiveMappingSessionAsync(Guid robotId, CancellationToken ct) => Task.FromResult(ActiveMappingRobots.Contains(robotId));
        public Task<bool> HasOpenPrimaryCommandAsync(Guid robotId, CancellationToken ct) => Task.FromResult(OpenPrimaryRobots.Contains(robotId));
        public Task<bool> HasOpenPoiCheckRunAsync(Guid robotId, CancellationToken ct) => Task.FromResult(OpenPoiCheckRobots.Contains(robotId));
        public Task<RobotCommand?> FindOpenNavCommandAsync(Guid robotId, CancellationToken ct) => Task.FromResult(Commands.SingleOrDefault(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.Nav && c.IsOpen));
        public Task<RobotCommand?> LockOpenNavCommandAsync(Guid robotId, CancellationToken ct) => FindOpenNavCommandAsync(robotId, ct);
        public Task<RobotCommand?> FindOpenPoiCheckGoToAsync(Guid robotId, CancellationToken ct) => Task.FromResult(Commands.SingleOrDefault(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.PoiCheck && c.Kind == RobotCommandKinds.GoTo && c.IsOpen));
        public Task<RobotCommand?> LockOpenPoiCheckGoToAsync(Guid robotId, CancellationToken ct) => FindOpenPoiCheckGoToAsync(robotId, ct);
        public Task<RobotCommand?> FindOpenPoiCheckCancelForRobotAsync(Guid robotId, CancellationToken ct) => Task.FromResult(Commands.FirstOrDefault(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.PoiCheck && c.Kind == RobotCommandKinds.Cancel && c.IsOpen));
        public Task<RobotCommand?> LockOpenPoiCheckCancelForRobotAsync(Guid robotId, CancellationToken ct) => FindOpenPoiCheckCancelForRobotAsync(robotId, ct);
        public Task<RobotCommand?> LockOpenPoiCheckCancelAsync(Guid goToCommandId, CancellationToken ct) => Task.FromResult(Commands.SingleOrDefault(c => c.TargetCommandId == goToCommandId && c.Kind == RobotCommandKinds.Cancel && c.IsOpen));
        public Task<PoiCheckRun?> FindByIdAsync(Guid runId, CancellationToken ct) => Task.FromResult(Runs.SingleOrDefault(r => r.Id == runId));
        public Task<PoiCheckRun?> LockByIdAsync(Guid runId, CancellationToken ct) => FindByIdAsync(runId, ct);
        public Task<PoiCheckRun?> LockByCommandIdAsync(Guid commandId, CancellationToken ct) => Task.FromResult(Runs.SingleOrDefault(r => r.RobotCommandId == commandId));
        public Task<IReadOnlyList<PoiCheckRun>> ListByPoiRevisionAsync(Guid poiRevisionId, CancellationToken ct) => Task.FromResult<IReadOnlyList<PoiCheckRun>>(Runs.Where(r => r.PoiRevisionId == poiRevisionId).ToArray());
        public Task<IReadOnlySet<Guid>> ListOpenPoiCheckRunRobotIdsAsync(CancellationToken ct) => Task.FromResult<IReadOnlySet<Guid>>(OpenPoiCheckRobots);
        public Task<PoiProposalRevision?> FindPoiRevisionWithDetailsAsync(Guid poiRevisionId, CancellationToken ct) => Task.FromResult(Revisions.SingleOrDefault(r => r.Id == poiRevisionId));
        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<Robot>>(Robots);
        public void Add(RobotCommand command) => Commands.Add(command);
        public void Add(PoiCheckRun run) => Runs.Add(run);
        public void AddAuditLog(AuditLog auditLog) => AuditLogs.Add(auditLog);
        public Task FlushAsync(CancellationToken ct) => Task.CompletedTask;
    }

    private sealed class FakeTelemetryStore : IFleetTelemetryStore
    {
        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot state, CancellationToken cancellationToken) =>
            Task.FromResult(new FleetTelemetryApplyResult(true, state));
        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => [];
        public void RecordRejected(string robotCode, FleetRejectedReport rejected) { }
        public FleetRejectedReport? GetLatestRejected(string robotCode) => null;
    }

    private sealed class FakeConnectionStore : IFleetRobotConnectionConfirmationStore
    {
        public Task<bool> TryRecordFirstAcceptedAsync(string robotCode, byte[] credentialHash, string mapKey, string frameId, DateTimeOffset acceptedAt, CancellationToken cancellationToken) => Task.FromResult(true);
    }

    private sealed class FakeNavStateStore(Guid robotId, bool initialNavActive) : IFleetRobotNavStateStore
    {
        public bool NavActive { get; private set; } = initialNavActive;
        public Task<(Guid RobotId, bool Changed)?> TrySyncNavActiveAsync(string robotCode, bool navActive, DateTimeOffset changedAt, CancellationToken cancellationToken)
        {
            var changed = NavActive != navActive;
            NavActive = navActive;
            return Task.FromResult<(Guid RobotId, bool Changed)?>((robotId, changed));
        }
    }
}
