using System.IO.Compression;
using System.Reflection;
using System.Text;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Commands.UploadEditedMapPackage;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Mapping.Commands.CancelMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.ReceiveMappingPreview;
using SmartCampus.Application.Features.Mapping.Commands.StartMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.StopMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.SweepMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;
using SmartCampus.Application.Features.Mapping.Queries.GetMappingSession;
using SmartCampus.Application.Features.Mapping.Queries.ListDueMappingSessions;
using SmartCampus.Application.Features.Mapping.Queries.ListMappingSessions;
using SmartCampus.Domain.Entities;
using SmartCampus.UnitTests.Support;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0092: Technical Staff scan a map with a robot that holds no map.</summary>
public sealed class RobotMappingSessionTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 9, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Start_RefusesARobotThatHoldsAMap()
    {
        var world = new World();
        world.Robot.AssignedMapVersionId = Guid.NewGuid();

        var error = await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync());

        Assert.Equal("ROBOT_MAP_ASSIGNED", error.Code);
        Assert.Equal("Bỏ gán bản đồ cho robot trước khi quét.", error.Message);
        Assert.Empty(world.Sessions.Sessions);
        Assert.Empty(world.Sessions.Commands);
    }

    [Theory]
    [InlineData("not-connected", "ROBOT_CREDENTIAL_NOT_CONFIRMED")]
    [InlineData("never-polled", "ROBOT_OFFLINE")]
    [InlineData("poll-stale", "ROBOT_OFFLINE")]
    [InlineData("in-tour", "ROBOT_IN_TOUR")]
    [InlineData("reserved", "ROBOT_RESERVED")]
    [InlineData("mapping", "ROBOT_MAPPING")]
    [InlineData("area-mapping", "AREA_MAPPING")]
    [InlineData("open-goto", "ROBOT_COMMAND_OPEN")]
    public async Task Start_RefusesEachUnmetCondition(string condition, string code)
    {
        var world = new World();
        switch (condition)
        {
            case "not-connected": world.Robot.FirstAcceptedSyncAt = null; break;
            case "never-polled": world.Polls.Clear(); break;
            case "poll-stale": world.Polls.Record(world.Robot.Id, T0.AddSeconds(-31)); break;
            case "in-tour": world.Robot.CurrentTourId = Guid.NewGuid(); break;
            case "reserved": world.Sessions.ReservedTourName = "Tour sáng"; break;
            case "mapping": world.Sessions.AddExisting(MappingSession.Start(world.Robot.Id, "tang-5", Guid.NewGuid(), Guid.NewGuid(), T0)); break;
            case "area-mapping": world.Sessions.AddExisting(MappingSession.Start(Guid.NewGuid(), "tang-6", Guid.NewGuid(), Guid.NewGuid(), T0)); break;
            case "open-goto":
                var goTo = RobotCommand.LoadMap(world.Robot.Id, null, null, null, null, T0, null);
                goTo.Deliver(Guid.NewGuid(), T0); // delivered: no longer withdrawable
                world.Sessions.Commands.Add(goTo);
                break;
        }

        var error = await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync());

        Assert.Equal(code, error.Code);
        Assert.DoesNotContain(world.Sessions.Commands, c => RobotCommandKinds.IsMapping(c.Kind));
    }

    [Fact]
    public async Task Start_ReportsTheFirstUnmetConditionInContractOrder()
    {
        var world = new World();
        world.Robot.FirstAcceptedSyncAt = null;
        world.Polls.Clear();
        world.Robot.AssignedMapVersionId = Guid.NewGuid();
        Assert.Equal("ROBOT_CREDENTIAL_NOT_CONFIRMED", (await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync())).Code);

        world.Robot.FirstAcceptedSyncAt = T0.AddMinutes(-5);
        Assert.Equal("ROBOT_OFFLINE", (await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync())).Code);

        world.Polls.Record(world.Robot.Id, T0.AddSeconds(-30)); // exactly at the window edge still counts as online
        Assert.Equal("ROBOT_MAP_ASSIGNED", (await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync())).Code);
    }

    [Fact]
    public void Rules_HonourTheConfiguredOnlineWindow()
    {
        var world = new World();
        var facts = new MappingStartFacts(world.Robot, T0.AddSeconds(-40), null, null, false);

        Assert.Equal("ROBOT_OFFLINE", MappingStartRules.Check(facts, T0, new MappingSettings())!.Code);
        Assert.Null(MappingStartRules.Check(facts, T0, new MappingSettings(onlineWindowSeconds: 60)));
        Assert.Throws<InvalidOperationException>(() => new MappingSettings(onlineWindowSeconds: 0));
    }

    [Fact]
    public async Task RobotList_ShowsLastPollAndTheSameStartAnswerAsTheStart()
    {
        var world = new World();
        var list = new ListPhysicalRobotsQueryHandler(OneRobot(world.Robot), world.RobotCommands, new NoTelemetry(), new FleetSyncSettings(TimeSpan.FromSeconds(30),
            TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5)), world.Clock,
            world.Sessions, world.Polls, world.Settings);

        var online = (await list.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None)).Single();
        Assert.Equal(T0.AddSeconds(-2), online.LastPollAt);
        Assert.Equal(new MappingStartView(true, null), online.MappingStart);

        world.Polls.Record(world.Robot.Id, T0.AddSeconds(-31));
        var offline = (await list.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None)).Single();
        Assert.Equal(new MappingStartView(false, "ROBOT_OFFLINE"), offline.MappingStart);
        Assert.Equal("ROBOT_OFFLINE", (await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync())).Code);

        world.Polls.Record(world.Robot.Id, T0);
        world.Sessions.ReservedTourName = "Tour sáng";
        var reserved = (await list.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None)).Single();
        Assert.Equal(new MappingStartView(false, "ROBOT_RESERVED"), reserved.MappingStart);

        world.Sessions.ReservedTourName = null;
        world.Sessions.Commands.Add(RobotCommand.LoadMap(world.Robot.Id, null, null, null, null, T0, null)); // undelivered: withdrawn
        Assert.Equal(new MappingStartView(true, null), (await list.Handle(new ListPhysicalRobotsQuery(), CancellationToken.None)).Single().MappingStart);
    }

    [Fact]
    public async Task Poll_RecordsTheRobotAsOnlineEvenWithoutAStream()
    {
        var world = new World();
        world.Polls.Clear();
        world.Clock.Now = T0.AddSeconds(7);

        // An idle robot without a map has no telemetry stream, so its poll is refused; it still proves the robot online.
        var refused = await Assert.ThrowsAsync<ConflictException>(() =>
            world.PollHandler().Handle(new PollRobotCommandCommand("AMR-01", Guid.NewGuid()), CancellationToken.None));
        Assert.Equal("STREAM_NOT_CURRENT", refused.Code);

        Assert.Equal(T0.AddSeconds(7), world.Polls.LastPollAt(world.Robot.Id));
    }

    [Fact]
    public async Task Start_RefusesADeactivatedRobot()
    {
        var world = new World();
        world.Robot.DeactivatedAt = T0.AddDays(-1);

        await Assert.ThrowsAnyAsync<Exception>(() => world.StartAsync());
        Assert.Empty(world.Sessions.Sessions);
    }

    [Fact]
    public async Task Start_QueuesStartMappingWithPurposeMapping_AndWithdrawsAnUndeliveredUnload()
    {
        var world = new World();
        var unload = RobotCommand.LoadMap(world.Robot.Id, null, null, null, null, T0.AddMinutes(-1), null);
        world.Sessions.Commands.Add(unload);

        var view = await world.StartAsync();

        Assert.Equal(MappingSessionStates.Running, view.State);
        Assert.Equal("tang-6", view.AreaKey);
        Assert.False(view.RobotMapRunning);
        Assert.Equal(RobotCommandStates.Cancelled, unload.State);
        Assert.Equal(StartMappingSessionCommandHandler.LoadMapSupersededReason, unload.ReasonCode);
        var start = Assert.Single(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StartMapping);
        Assert.Equal(RobotCommandPurposes.Mapping, start.Purpose);
        Assert.Equal(view.Id, start.MappingSessionId);
        Assert.Null(start.TourId);
        Assert.Null(start.LegId);
        Assert.Null(start.MapKey);
        Assert.Equal(start.Id, world.Sessions.Sessions.Single().StartCommandId);
        Assert.Contains(world.Sessions.Audits, a => a.Action == "MAPPING_SESSION_STARTED");
    }

    [Fact]
    public async Task Start_WithNewArea_CreatesTheArea_AndAReplayReturnsTheSameSession()
    {
        var world = new World();
        world.Maps.Areas.Clear();
        var requestId = Guid.NewGuid();

        var first = await world.StartAsync(requestId, areaKey: null, newArea: new NewMappingArea("tang-7", "Tầng 7"));
        var replay = await world.StartAsync(requestId, areaKey: null, newArea: new NewMappingArea("tang-7", "Tầng 7"));

        Assert.Equal(first.Id, replay.Id);
        Assert.Equal("Tầng 7", Assert.Single(world.Maps.Areas).DisplayName);
        Assert.Single(world.Sessions.Sessions);
    }

    [Fact]
    public async Task Stop_BeforeTheRobotStarted_IsRefused_ThenQueuesSaveFirstStopMapping()
    {
        var world = new World();
        var view = await world.StartAsync();
        var stop = new StopMappingSessionCommandHandler(world.Sessions, world.RobotCommands, world.Events, world.Clock);

        var early = await Assert.ThrowsAsync<ConflictException>(() => stop.Handle(new(world.Actor, view.Id), CancellationToken.None));
        Assert.Equal(StopMappingSessionCommandHandler.NotStartedCode, early.Code);

        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var saving = await stop.Handle(new(world.Actor, view.Id), CancellationToken.None);

        Assert.Equal(MappingSessionStates.Saving, saving.State);
        Assert.True(saving.RobotMapRunning);
        var stopCommand = Assert.Single(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StopMapping);
        Assert.Equal(stopCommand.Id, world.Sessions.Sessions.Single().StopCommandId);
        Assert.False((await world.Lifecycle.WireAsync(stopCommand, CancellationToken.None))!.Discard);
    }

    [Fact]
    public async Task StartMappingFailed_FailsTheSession_WithoutAMapVersion()
    {
        var world = new World();
        await world.StartAsync();

        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Failed, "LAUNCH_FAILED");

        var session = world.Sessions.Sessions.Single();
        Assert.Equal(MappingSessionStates.Failed, session.State);
        Assert.Equal("LAUNCH_FAILED", session.EndReason);
        Assert.Null(session.ResultMapVersionId);
        Assert.Empty(world.Maps.Versions);
        // "robot map" never ran, so nothing is left to discard.
        Assert.DoesNotContain(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StopMapping);
    }

    [Fact]
    public async Task StartMapping_BadCommandFromDelivered_FailsTheSessionWithThatReason()
    {
        var world = new World();
        await world.StartAsync();
        var start = world.Sessions.Commands.Single(c => c.Kind == RobotCommandKinds.StartMapping);
        start.Deliver(Guid.NewGuid(), T0); // delivered, never ACCEPTED: the bridge could not parse it

        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Failed, MappingEndReasons.BadCommand);

        Assert.Equal((RobotCommandStates.Failed, "BAD_COMMAND", (DateTimeOffset?)null), (start.State, start.ReasonCode, start.AcceptedAt));
        Assert.Equal((MappingSessionStates.Failed, "BAD_COMMAND"), (world.Session.State, world.Session.EndReason));
        Assert.DoesNotContain(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StopMapping);
    }

    [Fact]
    public async Task StopMapping_BadCommand_FailsTheSavingSessionLikeAFailedSave()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();

        await world.RobotAnswersAsync(RobotCommandKinds.StopMapping, RobotCommandStates.Failed, MappingEndReasons.BadCommand);

        Assert.Equal((MappingSessionStates.Failed, "BAD_COMMAND"), (world.Session.State, world.Session.EndReason));
        Assert.Null(world.Session.ResultMapVersionId);
    }

    [Fact]
    public async Task Cancel_WhileScanning_ClosesTheSession_AndQueuesADiscardStop()
    {
        var world = new World();
        var view = await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var cancel = new CancelMappingSessionCommandHandler(world.Sessions, world.RobotCommands, world.Lifecycle, world.Clock);

        var cancelled = await cancel.Handle(new(world.Actor, view.Id, "Sai khu vực"), CancellationToken.None);

        Assert.Equal(MappingSessionStates.Cancelled, cancelled.State);
        Assert.Equal(MappingEndReasons.CancelledByStaff, cancelled.EndReason);
        Assert.Equal("Sai khu vực", cancelled.EndNote);
        var discard = Assert.Single(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StopMapping);
        Assert.True((await world.Lifecycle.WireAsync(discard, CancellationToken.None))!.Discard);
        Assert.Contains(world.Sessions.Audits, a => a.Action == "MAPPING_SESSION_CANCELLED");
        // The robot is no longer MAPPING: the active-session lookup the map assignment uses finds nothing.
        Assert.Null(await world.Sessions.FindActiveForRobotAsync(world.Robot.Id, CancellationToken.None));
    }

    [Fact]
    public async Task Cancel_BeforeDelivery_WithdrawsTheStartMapping_AndQueuesNothing()
    {
        var world = new World();
        var view = await world.StartAsync();
        var cancel = new CancelMappingSessionCommandHandler(world.Sessions, world.RobotCommands, world.Lifecycle, world.Clock);

        await cancel.Handle(new(world.Actor, view.Id, null), CancellationToken.None);

        var start = Assert.Single(world.Sessions.Commands);
        Assert.Equal(RobotCommandStates.Cancelled, start.State);
    }

    [Fact]
    public async Task ScannedPackage_BecomesARobotScanVersion_AndCompletesTheSession()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();
        var upload = world.UploadHandler();

        var result = await upload.Handle(new(world.Robot.RobotCode, world.Session.Id, ValidPackage()), CancellationToken.None);

        Assert.NotNull(result.Version);
        var version = Assert.Single(world.Maps.Versions);
        Assert.Equal(MapVersionSources.RobotScan, version.Source);
        Assert.Equal(world.Robot.Id, version.ScannedByRobotId);
        Assert.Equal(world.Session.StartedAt, version.ScanStartedAt);
        Assert.NotNull(version.ScanEndedAt);
        Assert.Equal(world.Actor, version.UploadedByUserId);
        Assert.Equal("tang-6", version.AreaKey);
        Assert.Equal(MappingSessionStates.Completed, world.Session.State);
        Assert.Equal(version.Id, world.Session.ResultMapVersionId);

        // The robot's StopMapping ARRIVED carries the checksum of that package.
        await world.RobotAnswersAsync(RobotCommandKinds.StopMapping, RobotCommandStates.Arrived, null, result.Version!.Sha256);
        Assert.Equal(MappingSessionStates.Completed, world.Session.State);
        Assert.Single(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StopMapping);
    }

    // 16/12 (testhalA): the save wrote ReassignRobotAfterSave, which the runtime login may only insert, so the upload answered 500.
    [Fact]
    public async Task ScannedPackage_TakenByTheFreeRobot_LoadsIt_WithoutWritingTheInsertOnlyFlag()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();
        world.Maps.TakeScannedVersion = version =>
        {
            world.Robot.AssignedMapVersionId = version.Id;
            return world.Robot.RobotCode;
        };

        var result = await world.UploadHandler().Handle(new(world.Robot.RobotCode, world.Session.Id, ValidPackage()), CancellationToken.None);

        Assert.Equal((null, world.Robot.RobotCode), (result.Version!.ReplacedVersionNumber, result.Version.ReassignedRobotCode));
        Assert.False(world.Session.ReassignRobotAfterSave);
        Assert.Equal(world.Robot.RobotCode, MappingSessionView.From(world.Session, world.Sessions.Commands).ReassignedRobotCode);
        await world.RobotAnswersAsync(RobotCommandKinds.StopMapping, RobotCommandStates.Arrived, null, result.Version.Sha256);
        var load = Assert.Single(world.Sessions.Commands, c => c.IsOpen);
        Assert.Equal((RobotCommandKinds.LoadMap, (Guid?)world.Session.ResultMapVersionId), (load.Kind, load.MapVersionId));
    }

    [Fact]
    public async Task StopMappingResult_WithAnotherChecksum_IsAConflict()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();
        await world.UploadHandler().Handle(new(world.Robot.RobotCode, world.Session.Id, ValidPackage()), CancellationToken.None);

        var error = await Assert.ThrowsAsync<ConflictException>(() =>
            world.RobotAnswersAsync(RobotCommandKinds.StopMapping, RobotCommandStates.Arrived, null, new string('0', 64)));
        Assert.Equal(MappingSessionLifecycle.ResultSessionMismatchCode, error.Code);
    }

    [Fact]
    public async Task InvalidScannedPackage_FailsTheSession_AsPackageInvalid()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();

        var result = await world.UploadHandler().Handle(new(world.Robot.RobotCode, world.Session.Id, "not a zip"u8.ToArray()),
            CancellationToken.None);

        Assert.Null(result.Version);
        Assert.Equal(MappingErrorCodes.PackageInvalid, result.ErrorCode);
        Assert.Equal(MappingSessionStates.Failed, world.Session.State);
        Assert.Equal(MappingEndReasons.PackageInvalid, world.Session.EndReason);
        Assert.Empty(world.Maps.Versions);
    }

    [Fact]
    public async Task Package_ForASessionThatIsNotSaving_IsRefused()
    {
        var world = new World();
        await world.StartAsync();

        var error = await Assert.ThrowsAsync<ConflictException>(() =>
            world.UploadHandler().Handle(new(world.Robot.RobotCode, world.Session.Id, ValidPackage()), CancellationToken.None));
        Assert.Equal(UploadScannedMapPackageCommandHandler.NotSavingCode, error.Code);
    }

    [Fact]
    public async Task Start_ForARetiredArea_IsRefusedWithAREA_RETIRED_AndQueuesNothing()
    {
        // ADR-0097: "Ngừng sử dụng khu vực" left every version retired; a scan would add an in-use version to it.
        var world = new World();
        world.Maps.Versions.Add(new MapVersion { Id = Guid.NewGuid(), AreaKey = "tang-6", VersionNumber = 1,
            Source = MapVersionSources.Upload, PackageSha256 = new byte[32], RetiredAt = T0.AddDays(-1) });

        var error = await Assert.ThrowsAsync<ConflictException>(() => world.StartAsync());

        Assert.Equal(MappingErrorCodes.AreaRetired, error.Code);
        Assert.Empty(world.Sessions.Sessions);
        Assert.Empty(world.Sessions.Commands);
    }

    [Fact]
    public async Task Start_ForAnAreaWithAVersionStillInUse_IsNotTreatedAsRetired()
    {
        var world = new World();
        world.Maps.Versions.AddRange([
            new MapVersion { Id = Guid.NewGuid(), AreaKey = "tang-6", VersionNumber = 1, Source = MapVersionSources.Upload,
                PackageSha256 = new byte[32], RetiredAt = T0.AddDays(-1) },
            new MapVersion { Id = Guid.NewGuid(), AreaKey = "tang-6", VersionNumber = 2, Source = MapVersionSources.Upload,
                PackageSha256 = new byte[32] }]);

        var view = await world.StartAsync();

        Assert.Equal(MappingSessionStates.Running, view.State);
    }

    [Fact]
    public async Task Package_ForAnAreaRetiredDuringTheScan_FailsTheSession_AndAddsNoVersion()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();
        world.Maps.Versions.Add(new MapVersion { Id = Guid.NewGuid(), AreaKey = "tang-6", VersionNumber = 1,
            Source = MapVersionSources.Upload, PackageSha256 = new byte[32], RetiredAt = T0 });

        var result = await world.UploadHandler().Handle(new(world.Robot.RobotCode, world.Session.Id, ValidPackage()), CancellationToken.None);

        Assert.Null(result.Version);
        Assert.Equal(MappingErrorCodes.AreaRetired, result.ErrorCode);
        Assert.Equal(MappingSessionStates.Failed, world.Session.State);
        Assert.Equal(MappingEndReasons.AreaRetired, world.Session.EndReason);
        Assert.Single(world.Maps.Versions);
    }

    [Fact]
    public void Timeouts_DeliveredMappingCommandsCloseAfterLegResultTimeout()
    {
        var settings = new FleetCommandSettings(legResultTimeoutSeconds: 600);
        var start = RobotCommand.StartMapping(Guid.NewGuid(), Guid.NewGuid(), T0, null);
        Assert.Null(RobotCommandTimeouts.Decide(start, null, T0.AddHours(1), settings)); // pending: the sweeper's ROBOT_LOST
        start.Deliver(Guid.NewGuid(), T0);
        Assert.Null(RobotCommandTimeouts.Decide(start, Guid.NewGuid(), T0.AddMinutes(9), settings)); // no stream rule
        Assert.Equal(new RobotCommandTimeout(RobotCommandStates.Failed, "START_TIMEOUT"),
            RobotCommandTimeouts.Decide(start, null, T0.AddMinutes(11), settings));

        var stop = RobotCommand.StopMapping(Guid.NewGuid(), Guid.NewGuid(), T0, null);
        stop.Deliver(Guid.NewGuid(), T0);
        Assert.Equal("STOP_TIMEOUT", RobotCommandTimeouts.Decide(stop, null, T0.AddMinutes(11), settings)!.Reason);
    }

    [Fact]
    public async Task Sweeper_FailsASilentScan_AsRobotLost_AfterAbandonAfter()
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var mapping = new MappingSettings(abandonAfterMinutes: 10);
        var fleet = new FleetCommandSettings();
        var commands = world.Sessions.Commands.ToArray();

        Assert.Null(MappingSessionSweep.DueReason(world.Session, commands, T0.AddMinutes(9), T0.AddMinutes(18), mapping, fleet));
        Assert.Equal(MappingEndReasons.RobotLost,
            MappingSessionSweep.DueReason(world.Session, commands, T0.AddMinutes(1), T0.AddMinutes(12), mapping, fleet));

        world.Clock.Now = T0.AddMinutes(12);
        var due = new ListDueMappingSessionsQueryHandler(world.Sessions, world.RobotCommands, world.Previews, mapping, fleet, world.Clock);
        var sweep = new SweepMappingSessionCommandHandler(world.Sessions, world.RobotCommands, world.Previews, world.Lifecycle, mapping, fleet, world.Clock);
        Assert.Equal([world.Session.Id], await due.Handle(new ListDueMappingSessionsQuery(), CancellationToken.None));
        Assert.True(await sweep.Handle(new SweepMappingSessionCommand(world.Session.Id), CancellationToken.None));
        Assert.Equal(MappingSessionStates.Failed, world.Session.State);
        Assert.Equal(MappingEndReasons.RobotLost, world.Session.EndReason);
        Assert.Contains(world.Sessions.Commands, c => c.Kind == RobotCommandKinds.StopMapping); // discard
    }

    [Fact]
    public async Task Sweeper_FailsASavingSession_WhosePackageNeverCame()
    {
        var world = new World();
        await world.ScanUntilSavingAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StopMapping, RobotCommandStates.Arrived);
        var stop = world.Sessions.Commands.Single(c => c.Kind == RobotCommandKinds.StopMapping);
        var fleet = new FleetCommandSettings(legResultTimeoutSeconds: 600);

        Assert.Null(MappingSessionSweep.DueReason(world.Session, world.Sessions.Commands, null, stop.CompletedAt!.Value.AddMinutes(5),
            new MappingSettings(), fleet));
        Assert.Equal(MappingEndReasons.UploadMissing, MappingSessionSweep.DueReason(world.Session, world.Sessions.Commands, null,
            stop.CompletedAt!.Value.AddMinutes(11), new MappingSettings(), fleet));
    }

    [Fact]
    public async Task Preview_KeepsAtMostOneFramePerSecond_AndRefusesAnOversizedImage()
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var handler = new ReceiveMappingPreviewCommandHandler(world.Sessions, world.Previews, world.Events, new MappingSettings(), world.Clock);

        Assert.True((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);
        Assert.False((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);
        world.Clock.Now = T0.AddSeconds(1);
        Assert.True((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);

        await Assert.ThrowsAsync<FluentValidation.ValidationException>(() =>
            handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(513, 10)), CancellationToken.None));
    }

    [Fact]
    public async Task Preview_FirstAcceptedFrame_StampsFirstPreviewAtOnce()
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var handler = new ReceiveMappingPreviewCommandHandler(world.Sessions, world.Previews, world.Events, new MappingSettings(), world.Clock);
        Assert.Null(MappingSessionView.From(world.Session, world.Sessions.Commands, null).FirstPreviewAt);

        // A refused frame does not count.
        world.Clock.Now = T0.AddSeconds(4);
        await Assert.ThrowsAsync<FluentValidation.ValidationException>(() =>
            handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(513, 10)), CancellationToken.None));
        Assert.Null(world.Session.FirstPreviewAt);

        world.Clock.Now = T0.AddSeconds(5);
        Assert.True((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);
        Assert.Equal(T0.AddSeconds(5), world.Session.FirstPreviewAt);

        // Dropped as too fast, then a later frame that rewrites LastPreviewAt: FirstPreviewAt stays.
        world.Clock.Now = T0.AddSeconds(5.5);
        Assert.False((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);
        world.Clock.Now = T0.AddSeconds(40);
        Assert.True((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);
        Assert.Equal(T0.AddSeconds(40), world.Session.LastPreviewAt);
        var view = MappingSessionView.From(world.Session, world.Sessions.Commands, null);
        Assert.Equal(T0.AddSeconds(5), view.FirstPreviewAt);
        Assert.Equal(T0.AddSeconds(40), view.LastPreviewAt);
    }

    [Fact]
    public async Task SessionView_CarriesTheLiveScanStatus_FromThePreviewAndThePollTracker()
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var handler = new ReceiveMappingPreviewCommandHandler(world.Sessions, world.Previews, world.Events, new MappingSettings(), world.Clock);
        var get = new GetMappingSessionQueryHandler(world.Sessions, world.RobotCommands, world.Previews, world.Polls);
        var list = new ListMappingSessionsQueryHandler(world.Sessions, world.RobotCommands, world.Previews, world.Polls);
        var grid = new MappingPreviewGrid(400, 300, 0.05, -10, -7.5, 1, 1200);

        world.Clock.Now = T0.AddSeconds(3);
        await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0.AddSeconds(2), Png(400, 300), grid,
            new MappingRobotPose(1.5, -2, 0.25)), CancellationToken.None);
        var view = await get.Handle(new GetMappingSessionQuery(world.Session.Id),
            CancellationToken.None);

        Assert.Equal(T0.AddSeconds(-2), view.LastPollAt);
        Assert.Equal(T0.AddSeconds(3), view.LastPreviewAt);
        Assert.Equal(1200, view.KnownCells);
        Assert.Equal(0.05, view.Resolution);
        Assert.Equal(T0.AddSeconds(3), view.LastMapChangeAt);
        Assert.Equal(new MappingRobotPose(1.5, -2, 0.25), view.RobotPose);
        Assert.Equal(new MappingPreviewImageView(400, 300, T0.AddSeconds(2), 400, 300, -10, -7.5, 1), view.PreviewImage);
        Assert.Equal(RobotCommandStates.Arrived, view.StartCommand!.Status);
        Assert.Null(view.StartCommand.FailureReason);
        Assert.Equal(T0, view.StartCommand.UpdatedAt);
        Assert.Null(view.StopCommand);

        // The same number of known cells: the scan stands still since the last change; no TF: no pose.
        world.Clock.Now = T0.AddSeconds(20);
        await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0.AddSeconds(19), Png(400, 300), grid, null), CancellationToken.None);
        var still = (await list.Handle(new ListMappingSessionsQuery(true),
            CancellationToken.None)).Single();
        Assert.Equal(T0.AddSeconds(3), still.LastMapChangeAt);
        Assert.Null(still.RobotPose);

        world.Clock.Now = T0.AddSeconds(30);
        await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0.AddSeconds(29), Png(400, 300), grid with { KnownCells = 1500 },
            null), CancellationToken.None);
        Assert.Equal(T0.AddSeconds(30), MappingSessionView.From(world.Session, world.Sessions.Commands, world.Previews.Get(world.Session.Id))
            .LastMapChangeAt);
    }

    [Fact]
    public async Task SessionView_FromAnOlderBridge_HasThePreviewButNoGridOrPose()
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var handler = new ReceiveMappingPreviewCommandHandler(world.Sessions, world.Previews, world.Events, new MappingSettings(), world.Clock);

        Assert.True((await handler.Handle(new(world.Robot.RobotCode, world.Session.Id, T0, Png(64, 64)), CancellationToken.None)).Accepted);
        var view = MappingSessionView.From(world.Session, world.Sessions.Commands, world.Previews.Get(world.Session.Id));

        Assert.Null(view.KnownCells);
        Assert.Null(view.Resolution);
        Assert.Null(view.LastMapChangeAt);
        Assert.Null(view.RobotPose);
        Assert.Equal(new MappingPreviewImageView(64, 64, T0, null, null, null, null, null), view.PreviewImage);
        Assert.Null(view.LastPollAt);
    }

    [Theory]
    [InlineData(0, 300, 0.05, 1, 10)]
    [InlineData(400, 300, 0, 1, 10)]
    [InlineData(400, 300, 0.05, 0, 10)]
    [InlineData(400, 300, 0.05, 1, 120_001)]
    public async Task Preview_RefusesInconsistentGridMetadata(int width, int height, double resolution, int cellsPerPixel, int knownCells)
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var handler = new ReceiveMappingPreviewCommandHandler(world.Sessions, world.Previews, world.Events, new MappingSettings(), world.Clock);

        var error = await Assert.ThrowsAsync<FluentValidation.ValidationException>(() => handler.Handle(new(world.Robot.RobotCode,
            world.Session.Id, T0, Png(64, 64), new MappingPreviewGrid(width, height, resolution, 0, 0, cellsPerPixel, knownCells)),
            CancellationToken.None));

        Assert.Equal("PREVIEW_INVALID", Assert.Single(error.Errors).ErrorCode);
        Assert.Null(world.Previews.Get(world.Session.Id));
    }

    [Fact]
    public async Task SessionView_ReportsAFailedStartWithItsReason()
    {
        var world = new World();
        await world.StartAsync();
        world.Clock.Now = T0.AddSeconds(8);
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Failed, "LAUNCH_FAILED");

        var view = MappingSessionView.From(world.Session, world.Sessions.Commands);

        Assert.Equal(new MappingCommandStatusView(world.Session.StartCommandId!.Value, RobotCommandStates.Failed, "LAUNCH_FAILED", T0.AddSeconds(8)),
            view.StartCommand);
    }

    [Fact]
    public async Task Poll_DeliversStartMapping_WithoutTelemetry_AndOnlyToTheStreamThatReceivedIt()
    {
        var world = new World();
        var view = await world.StartAsync();
        var poll = world.PollHandler();

        var stream = Guid.NewGuid();
        var first = await poll.Handle(new("AMR-01", stream), CancellationToken.None);
        Assert.Equal(RobotCommandKinds.StartMapping, first.Command!.Kind);
        Assert.Equal(new MappingCommandWire(view.Id, "tang-6", false), first.Mapping);
        Assert.Equal(RobotCommandStates.Delivered, first.Command.State);
        Assert.Equal(first.Command.Id, (await poll.Handle(new("AMR-01", stream), CancellationToken.None)).Command!.Id);
        Assert.Null((await poll.Handle(new("AMR-01", Guid.NewGuid()), CancellationToken.None)).Command);
    }

    // 16/12 (amr_02): the bridge restarted right after it got StartMapping; the robot stayed ROBOT_COMMAND_OPEN for 10 minutes,
    // also after the scan was cancelled.
    [Theory]
    [InlineData(true, MappingSessionStates.Cancelled, MappingEndReasons.CancelledByStaff)]
    [InlineData(false, MappingSessionStates.Failed, MappingEndReasons.StreamChanged)]
    public async Task Poll_FromARestartedBridge_ClosesAnUnansweredStart_AndFreesTheRobotAfterADiscard(bool cancelled, string state, string reason)
    {
        var world = new World();
        var view = await world.StartAsync();
        var poll = world.PollHandler();
        var start = (await poll.Handle(new("AMR-01", Guid.NewGuid()), CancellationToken.None)).Command!;
        if (cancelled)
            await new CancelMappingSessionCommandHandler(world.Sessions, world.RobotCommands, world.Lifecycle, world.Clock)
                .Handle(new(world.Actor, view.Id, null), CancellationToken.None);

        var restarted = Guid.NewGuid();
        world.Clock.Now = T0.Add(MappingSessionLifecycle.StartAnswerGrace);
        Assert.Null((await poll.Handle(new("AMR-01", restarted), CancellationToken.None)).Command);
        Assert.Equal(RobotCommandStates.Delivered, start.State); // an ACCEPTED may still be on its way

        world.Clock.Now = T0.Add(MappingSessionLifecycle.StartAnswerGrace).AddSeconds(1);
        Assert.Null((await poll.Handle(new("AMR-01", restarted), CancellationToken.None)).Command);
        Assert.Equal((RobotCommandStates.Failed, MappingEndReasons.StreamChanged), (start.State, start.ReasonCode));
        Assert.Equal((state, reason), (world.Session.State, world.Session.EndReason));

        var discard = await poll.Handle(new("AMR-01", restarted), CancellationToken.None);
        Assert.Equal(RobotCommandKinds.StopMapping, discard.Command!.Kind);
        Assert.True(discard.Mapping!.Discard);
        await world.RobotAnswersAsync(RobotCommandKinds.StopMapping, RobotCommandStates.Cancelled, "DISCARDED");
        Assert.DoesNotContain(world.Sessions.Commands, c => c.IsOpen);
    }

    [Fact]
    public async Task Poll_FromAnotherStream_LeavesAnAcceptedStartAlone()
    {
        var world = new World();
        await world.StartAsync();
        var poll = world.PollHandler();
        var start = (await poll.Handle(new("AMR-01", Guid.NewGuid()), CancellationToken.None)).Command!;
        start.Accept(T0.AddSeconds(1));
        world.Clock.Now = T0.AddMinutes(2);

        Assert.Null((await poll.Handle(new("AMR-01", Guid.NewGuid()), CancellationToken.None)).Command);

        Assert.Equal((RobotCommandStates.Accepted, MappingSessionStates.Running), (start.State, world.Session.State));
    }

    [Theory]
    [InlineData(RobotCommandStates.Arrived)]
    [InlineData(RobotCommandStates.Failed)]
    [InlineData(RobotCommandStates.Rejected)]
    public async Task Rescan_DeliversItsAutoUnload_ThenStartsMappingHoweverTheUnloadEnded(string answer)
    {
        var world = new World();
        var (session, unload) = world.RescanWaitingForItsUnload();
        var (fleet, stream) = (world.Fleet(), Guid.NewGuid());

        Assert.Same(unload, (await fleet.PollAsync(stream)).Command);
        Assert.Null(session.StartCommandId);
        await fleet.ReportAsync(new(world.Robot.RobotCode, unload.Id, null, stream,
            answer == RobotCommandStates.Rejected ? CommandResultPhases.Rejected : CommandResultPhases.Terminal,
            answer == RobotCommandStates.Rejected ? null : answer, null, T0));

        var start = Assert.Single(world.Sessions.Commands, command => command.Kind == RobotCommandKinds.StartMapping);
        Assert.Equal((Guid?)start.Id, session.StartCommandId);
        Assert.Same(start, (await fleet.PollAsync(stream)).Command);
    }

    [Fact]
    public async Task Rescan_WhoseUnloadNeverEnds_StartsMappingAfter60Seconds_InTheSamePoll()
    {
        var world = new World();
        var (session, unload) = world.RescanWaitingForItsUnload();
        var (fleet, stream) = (world.Fleet(), Guid.NewGuid());
        await fleet.PollAsync(stream);
        world.Clock.Now = T0.AddSeconds(59);
        Assert.Same(unload, (await fleet.PollAsync(stream)).Command);
        world.Clock.Now = T0.AddSeconds(60);

        var next = (await fleet.PollAsync(stream)).Command;

        Assert.Equal((RobotCommandStates.Cancelled, "UNLOAD_TIMEOUT"), (unload.State, unload.ReasonCode));
        Assert.Equal((RobotCommandKinds.StartMapping, session.StartCommandId), (next!.Kind, (Guid?)next.Id));
    }

    [Fact]
    public async Task Poll_NeverDeliversALoadMap_WhileTheRobotIsMapping()
    {
        var world = new World();
        await world.StartAsync();
        await world.RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
        var loadMap = RobotCommand.LoadMap(world.Robot.Id, Guid.NewGuid(), "tang-6-v1", "map", new byte[32], T0, null);
        world.RobotCommands.Add(loadMap);

        var error = await Assert.ThrowsAsync<ConflictException>(() =>
            world.PollHandler().Handle(new("AMR-01", Guid.NewGuid()), CancellationToken.None));

        Assert.Equal("STREAM_NOT_CURRENT", error.Code); // past the LoadMap branch, and no telemetry
        Assert.Equal(RobotCommandStates.Pending, loadMap.State);
    }

    [Fact]
    public async Task EditedPackage_IsRefusedOnAnUploadedVersion_AndStoredAsEditedFromAScan()
    {
        var world = new World();
        var uploaded = new MapVersion { Id = Guid.NewGuid(), AreaKey = "tang-6", VersionNumber = 1, Source = MapVersionSources.Upload,
            PackageSha256 = new byte[32], AreaKeyNavigation = world.Maps.Areas[0] };
        var scanned = new MapVersion { Id = Guid.NewGuid(), AreaKey = "tang-6", VersionNumber = 2, Source = MapVersionSources.RobotScan,
            PackageSha256 = new byte[32], AreaKeyNavigation = world.Maps.Areas[0] };
        world.Maps.Versions.AddRange([uploaded, scanned]);
        var handler = new UploadEditedMapPackageCommandHandler(world.Maps.Proxy, new NoRequestLock(), world.Clock);

        var refused = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new(world.Actor, uploaded.Id, Guid.NewGuid(), ValidPackage()), CancellationToken.None));
        Assert.Equal(UploadEditedMapPackageCommandHandler.NotEditableCode, refused.Code);

        var view = await handler.Handle(new(world.Actor, scanned.Id, Guid.NewGuid(), ValidPackage()), CancellationToken.None);

        Assert.Equal(MapVersionSources.Edited, view.Source);
        Assert.Equal(scanned.Id, view.SourceMapVersionId);
        Assert.Equal(2, view.SourceVersionNumber);
        Assert.Equal(3, view.VersionNumber);
        Assert.Equal("tang-6", view.AreaKey);
        var stored = world.Maps.Versions.Single(v => v.Id == view.Id);
        Assert.Null(stored.ScannedByRobotId);
    }

    private sealed class NoRequestLock : IMapPoiRequestLock
    {
        public Task LockRequestAsync(Guid actorUserId, Guid requestId, string operation, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private static byte[] Png(int width, int height)
    {
        var bytes = new byte[33];
        new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R' }.CopyTo(bytes, 0);
        bytes[16] = (byte)(width >> 24); bytes[17] = (byte)(width >> 16); bytes[18] = (byte)(width >> 8); bytes[19] = (byte)width;
        bytes[20] = (byte)(height >> 24); bytes[21] = (byte)(height >> 16); bytes[22] = (byte)(height >> 8); bytes[23] = (byte)height;
        bytes[24] = 8; bytes[25] = 0;
        return bytes;
    }

    internal static byte[] ValidPackage()
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            Write(archive, "map.yaml", Encoding.UTF8.GetBytes(
                "image: campus.pgm\nmode: trinary\nresolution: 0.05\norigin: [-1.0, -2.0, 0.0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\n"));
            Write(archive, "campus.pgm", Encoding.ASCII.GetBytes("P2\n2 2\n255\n255 0\n0 255\n"));
        }
        return stream.ToArray();
    }

    private static void Write(ZipArchive archive, string name, byte[] bytes)
    {
        using var output = archive.CreateEntry(name).Open();
        output.Write(bytes);
    }

    private sealed class World
    {
        public readonly Guid Actor = Guid.NewGuid();
        public readonly Robot Robot = new()
        {
            Id = Guid.NewGuid(), RobotCode = "AMR-01", SourceType = "PHYSICAL", CredentialHash = new byte[32],
            FirstAcceptedSyncAt = T0.AddMinutes(-5), RowVersion = [1]
        };
        public readonly MutableClock Clock = new(T0);
        public readonly FakeMaps Maps = new();
        public readonly FakeSessions Sessions;
        public readonly Previews Previews = new();
        public readonly MappingEventQueue Events = new();
        public readonly MappingSessionLifecycle Lifecycle;
        public readonly MappingSettings Settings = new();
        public readonly PollTrackerStub Polls = new();
        public readonly InMemoryRobotCommands RobotCommands = new();

        public World()
        {
            Sessions = new FakeSessions(this);
            Lifecycle = new MappingSessionLifecycle(Sessions, RobotCommands, Previews, Events);
            Polls.Record(Robot.Id, T0.AddSeconds(-2)); // online: polled 2 s ago
        }

        public MappingSession Session => Sessions.Sessions.Single();

        public Task<MappingSessionView> StartAsync(Guid? requestId = null, string? areaKey = "tang-6", NewMappingArea? newArea = null) =>
            new StartMappingSessionCommandHandler(Sessions, RobotCommands, Maps.Proxy, Events, Settings, Polls, Clock)
                .Handle(new(Actor, requestId ?? Guid.NewGuid(), Robot.Id, areaKey, newArea), CancellationToken.None);

        /// <summary>Rule A2 (ADR-0099): the rescan first unloads the robot's map, so StartMapping is not queued yet.</summary>
        public (MappingSession Session, RobotCommand Unload) RescanWaitingForItsUnload()
        {
            var session = MappingSession.Start(Robot.Id, "tang-6", Actor, Guid.NewGuid(), Clock.Now, reassignRobotAfterSave: true);
            Sessions.Add(session);
            var unload = RobotCommand.LoadMap(Robot.Id, null, null, null, null, Clock.Now, Actor);
            RobotCommands.Add(unload);
            return (session, unload);
        }

        public async Task ScanUntilSavingAsync()
        {
            var view = await StartAsync();
            await RobotAnswersAsync(RobotCommandKinds.StartMapping, RobotCommandStates.Arrived);
            await new StopMappingSessionCommandHandler(Sessions, RobotCommands, Events, Clock).Handle(new(Actor, view.Id), CancellationToken.None);
        }

        /// <summary>The robot takes its last command of <paramref name="kind"/>, if it has not yet, and reports its end.</summary>
        public Task RobotAnswersAsync(string kind, string outcome, string? reason = null, string? sha = null)
        {
            var command = Sessions.Commands.Last(c => c.Kind == kind);
            if (command.State == RobotCommandStates.Pending) command.Deliver(Guid.NewGuid(), Clock.Now);
            return Fleet().ReportAsync(new(Robot.RobotCode, command.Id, null, command.DeliveredStreamId!.Value, CommandResultPhases.Terminal,
                outcome, reason, Clock.Now, new(null, sha, null, null, null)));
        }

        public FleetCommandHarness Fleet() =>
            new(Robot, Clock) { Commands = RobotCommands, MappingSessions = Sessions, Mapping = Lifecycle, Polls = Polls };

        public PollRobotCommandCommandHandler PollHandler() => Fleet().PollHandler();

        public UploadScannedMapPackageCommandHandler UploadHandler() =>
            new(Sessions, Maps.Proxy, Lifecycle, Previews, Events, Clock);
    }

    private static IPhysicalRobotRepository OneRobot(Robot robot)
    {
        var repository = DispatchProxy.Create<IPhysicalRobotRepository, Dispatch>();
        ((Dispatch)(object)repository).Handler = (method, _) => method.Name switch
        {
            nameof(IPhysicalRobotRepository.ListPhysicalRobotsAsync) => Task.FromResult<IReadOnlyList<Robot>>([robot]),
            nameof(IPhysicalRobotRepository.ListLatestDeploymentChecksAsync) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]),
            _ => throw new NotSupportedException(method.Name)
        };
        return repository;
    }

    private sealed class FakeSessions(World world) : IMappingSessionRepository
    {
        public readonly List<MappingSession> Sessions = [];
        public List<RobotCommand> Commands => world.RobotCommands.Commands;
        public readonly List<AuditLog> Audits = [];
        public string? ReservedTourName;

        public void AddExisting(MappingSession session) => Add(session);

        public Task LockStartRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct) => Task.CompletedTask;
        public Task LockRobotAsync(Guid robotId, CancellationToken ct) => Task.CompletedTask;
        public Task<MappingSession?> FindByRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct) =>
            Task.FromResult(Sessions.SingleOrDefault(s => s.StartedByUserId == actorUserId && s.RequestId == requestId));
        public Task<Robot?> ReadPhysicalRobotAsync(Guid robotId, CancellationToken ct) =>
            Task.FromResult(robotId == world.Robot.Id ? world.Robot : null);
        public Task<Robot?> FindPhysicalRobotByCodeAsync(string robotCode, CancellationToken ct) =>
            Task.FromResult(robotCode == world.Robot.RobotCode ? world.Robot : null);
        public Task<string?> FindEffectiveReservationTourNameAsync(Guid robotId, DateTimeOffset now, CancellationToken ct) =>
            Task.FromResult(ReservedTourName);
        public Task<MappingSession?> LockAsync(Guid sessionId, CancellationToken ct) => Task.FromResult(Sessions.SingleOrDefault(s => s.Id == sessionId));
        public Task<MappingSession?> LockActiveForRobotAsync(Guid robotId, CancellationToken ct) => FindActiveForRobotAsync(robotId, ct);
        public Task<MappingSession?> FindActiveForRobotAsync(Guid robotId, CancellationToken ct) =>
            Task.FromResult(Sessions.SingleOrDefault(s => s.RobotId == robotId && s.IsActive));
        public Task<MappingSession?> FindActiveForAreaAsync(string areaKey, CancellationToken ct) =>
            Task.FromResult(Sessions.SingleOrDefault(s => s.AreaKey == areaKey && s.IsActive));
        public Task<bool> IsAreaRetiredAsync(string areaKey, CancellationToken ct)
        {
            var versions = world.Maps.Versions.Where(v => v.AreaKey == areaKey).ToArray();
            return Task.FromResult(versions.Length > 0 && versions.All(v => v.RetiredAt is not null));
        }
        public Task<MappingSession?> ReadAsync(Guid sessionId, CancellationToken ct)
        {
            // Like the EF read, the result version comes with the session.
            var session = Sessions.SingleOrDefault(s => s.Id == sessionId);
            if (session is not null) session.ResultMapVersion = world.Maps.Versions.SingleOrDefault(v => v.Id == session.ResultMapVersionId);
            return Task.FromResult(session);
        }
        public Task<IReadOnlyList<MappingSession>> ListAsync(bool activeOnly, int take, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<MappingSession>>(Sessions.Where(s => !activeOnly || s.IsActive).Take(take).ToArray());
        public Task<IReadOnlyDictionary<Guid, string>> ListEffectiveReservationTourNamesAsync(DateTimeOffset now, CancellationToken ct) =>
            Task.FromResult<IReadOnlyDictionary<Guid, string>>(ReservedTourName is null
                ? new Dictionary<Guid, string>() : new Dictionary<Guid, string> { [world.Robot.Id] = ReservedTourName });
        public Task FlushAsync(CancellationToken ct)
        {
            // The one open primary command per robot (UX_RobotCommands_OneOpenPrimary) holds at every flush.
            Assert.True(Commands.Where(c => c.IsOpen && c.Kind != RobotCommandKinds.Cancel).GroupBy(c => c.RobotId).All(g => g.Count() == 1));
            return Task.CompletedTask;
        }
        public Task TouchPreviewAsync(Guid sessionId, DateTimeOffset at, CancellationToken ct)
        {
            var session = Sessions.Single(s => s.Id == sessionId);
            if (session.LastPreviewAt is null) session.FirstPreviewAt = at; // as the EF ExecuteUpdate
            session.LastPreviewAt = at;
            return Task.CompletedTask;
        }
        public void Add(MappingSession session)
        {
            session.Robot = session.RobotId == world.Robot.Id ? world.Robot : new Robot { Id = session.RobotId, RobotCode = "AMR-02" };
            session.AreaKeyNavigation = world.Maps.Areas.SingleOrDefault(a => a.AreaKey == session.AreaKey)
                ?? new MapArea { AreaKey = session.AreaKey, DisplayName = session.AreaKey };
            session.RowVersion = [1];
            Sessions.Add(session);
        }
        public void AddAuditLog(AuditLog auditLog) => Audits.Add(auditLog);
    }

    /// <summary>The map repository calls a scan and a start make, over lists.</summary>
    private sealed class FakeMaps
    {
        public readonly List<MapArea> Areas = [new() { AreaKey = "tang-6", DisplayName = "Tầng 6" }, new() { AreaKey = "tang-5", DisplayName = "Tầng 5" }];
        public readonly List<MapVersion> Versions = [];
        public Func<MapVersion, string?> TakeScannedVersion = _ => null;
        public readonly IMapVersionRepository Proxy;

        public FakeMaps()
        {
            Proxy = DispatchProxy.Create<IMapVersionRepository, Dispatch>();
            ((Dispatch)(object)Proxy).Handler = Invoke;
        }

        private object? Invoke(MethodInfo method, object?[] args) => method.Name switch
        {
            nameof(IMapVersionRepository.LockAreaAsync) => Task.FromResult(Areas.SingleOrDefault(a => a.AreaKey == (string)args[0]!)),
            nameof(IMapVersionRepository.LockNewAreaNamesAsync) => Task.CompletedTask,
            nameof(IMapVersionRepository.ListAreasHoldingNamesAsync) => Task.FromResult<IReadOnlyList<MapArea>>(Areas.ToArray()),
            nameof(IMapVersionRepository.ListMapAreaOptionsAsync) => Task.FromResult<IReadOnlyList<MapAreaOption>>(Areas
                .Select(a => new MapAreaOption(a.AreaKey, a.DisplayName, Versions.Count(v => v.AreaKey == a.AreaKey && v.RetiredAt is null)))
                .ToArray()),
            nameof(IMapVersionRepository.FindVersionNumberByPackageAsync) => Task.FromResult(Versions
                .Where(v => v.AreaKey == (string)args[0]! && v.PackageSha256.SequenceEqual((byte[])args[1]!)).Select(v => (int?)v.VersionNumber).SingleOrDefault()),
            nameof(IMapVersionRepository.FindActiveVersionByPackageAsync) => Task.FromResult<ActiveMapPackageMatch?>(null),
            nameof(IMapVersionRepository.GetNextMapVersionAsync) => Task.FromResult(Versions.Count(v => v.AreaKey == (string)args[0]!) + 1),
            nameof(IMapVersionRepository.FindMapVersionAsync) => Task.FromResult(Versions.SingleOrDefault(v => v.Id == (Guid)args[0]!)),
            "Add" when args[0] is MapArea area => Do(() => Areas.Add(area)),
            "Add" when args[0] is MapVersion version => Do(() => Versions.Add(version)),
            nameof(IMapVersionRepository.AddAuditLog) => null,
            nameof(IMapVersionRepository.FindMapUploadRequestAsync) => Task.FromResult(Versions
                .SingleOrDefault(v => v.UploadedByUserId == (Guid)args[0]! && v.UploadRequestId == (Guid)args[1]!)),
            nameof(IMapVersionRepository.FlushAsync) => Task.CompletedTask,
            nameof(IMapVersionRepository.HasPassedDeploymentCheckAsync) => Task.FromResult(false),
            nameof(IMapVersionRepository.TryReplaceUncheckedAssignedInAreaAsync) => Task.FromResult<MapVersionReplacementInfo?>(null),
            nameof(IMapVersionRepository.ReplaceUncheckedVersionForRobotAsync) => Task.FromResult<MapVersionReplacementInfo?>(null),
            nameof(IMapVersionRepository.AssignScannedVersionToFreeRobotAsync) => Task.FromResult(TakeScannedVersion((MapVersion)args[1]!)),
            _ => throw new NotSupportedException(method.Name)
        };

        private static object? Do(Action action)
        {
            action();
            return null;
        }
    }

    public class Dispatch : DispatchProxy
    {
        public Func<MethodInfo, object?[], object?> Handler { get; set; } = (_, _) => null;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Handler(targetMethod!, args ?? []);
    }

    /// <summary>The same rule as the Infrastructure store: one frame per session, none closer than the gap.</summary>
    private sealed class Previews : IMappingPreviewStore
    {
        private readonly Dictionary<Guid, MappingPreviewFrame> frames = [];
        public bool TryPut(Guid sessionId, MappingPreviewFrame frame, TimeSpan minimumGap)
        {
            if (frames.TryGetValue(sessionId, out var current) && frame.ReceivedAt - current.ReceivedAt < minimumGap) return false;
            frames[sessionId] = frame;
            return true;
        }
        public MappingPreviewFrame? Get(Guid sessionId) => frames.GetValueOrDefault(sessionId);
        public void Remove(Guid sessionId) => frames.Remove(sessionId);
    }

    private sealed class NoTelemetry : SmartCampus.Application.Common.Abstractions.FleetSync.IFleetTelemetryStore
    {
        public Task<SmartCampus.Application.Common.Abstractions.FleetSync.FleetTelemetryApplyResult> ApplyAsync(
            SmartCampus.Application.Common.Abstractions.FleetSync.FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public IReadOnlyList<SmartCampus.Application.Common.Abstractions.FleetSync.FleetTelemetrySnapshot> GetLatest() => [];
        public void RecordRejected(string robotCode, SmartCampus.Application.Common.Abstractions.FleetSync.FleetRejectedReport report) { }
        public SmartCampus.Application.Common.Abstractions.FleetSync.FleetRejectedReport? GetLatestRejected(string robotCode) => null;
    }

    private sealed class MutableClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
