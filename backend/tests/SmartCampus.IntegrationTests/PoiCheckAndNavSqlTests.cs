using System.IO.Compression;
using System.Text;
using MediatR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SmartCampus.Application;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;
using SmartCampus.Application.Features.MapPoi.Commands.ConfirmPoiCheckCamera;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;
using SmartCampus.Application.Features.MapPoi.Commands.StartPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.Commands.SubmitPoiProposal;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiRevisionCheckRuns;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure;

namespace SmartCampus.IntegrationTests;

[Trait("Category", "SqlIntegration")]
public sealed class PoiCheckAndNavSqlTests
{
    private const string RobotCode = "amr_poicheck";
    private const string EvidenceCloud = "demo-cloud";

    [SchemaV11Fact]
    public async Task V132UpgradePatch_FromV131Snapshot_AppliesIdempotently_AndUpdatesVersion()
    {
        await using var db = await SchemaV11Tests.TestDatabase.CreateAsync("snapshot-v1.31.sql");
        await db.ExecuteAsync("EXEC sys.sp_addextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.31';");
        await db.ApplyFileAsync("upgrade-v1.31-to-v1.32-nav-and-poi-check.sql");
        await db.ApplyFileAsync("upgrade-v1.31-to-v1.32-nav-and-poi-check.sql");

        Assert.Equal("1.32", await db.ScalarAsync<string>(
            "SELECT CONVERT(nvarchar(32), value) FROM sys.extended_properties WHERE class=0 AND name=N'CampusTourSchemaVersion';"));
        Assert.NotNull(await db.ScalarAsync<int?>(
            "SELECT OBJECT_ID(N'dbo.PoiCheckRuns', N'U');"));
        Assert.NotNull(await db.ScalarAsync<short?>(
            "SELECT COL_LENGTH(N'dbo.Robots', N'NavActive');"));
    }

    [SchemaV11Fact]
    public async Task StartNav_ThenPoiCheckRun_ArrivedWithinTolerance_ThenCameraConfirm_RecordsPass()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();

        var run = await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId));
        Assert.Equal(PoiCheckRunStatuses.Queued, run.Status);

        h.PushHealthyTelemetry();
        var polled = await h.Send(new PollRobotCommandCommand(RobotCode, h.StreamId));
        Assert.NotNull(polled.Command);
        Assert.Equal(RobotCommandKinds.GoTo, polled.Command!.Kind);
        Assert.Null(polled.Command.LegId);

        await h.Send(new ReportCommandResultCommand(RobotCode, polled.Command.Id, null, h.StreamId,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, h.Now,
            ArrivedPose: new CommandArrivedPose(1.3, 2.0, 10.0, "map", h.MapVersionId)));

        var arrived = await h.Send(new GetPoiCheckRunQuery(run.Id));
        Assert.Equal(PoiCheckRunStatuses.Arrived, arrived.Status);
        Assert.Null(arrived.Result);
        Assert.NotNull(arrived.DistanceErrorM);
        Assert.True(arrived.DistanceErrorM!.Value <= 0.5);
        Assert.True(arrived.YawErrorDeg!.Value <= 20.0);

        // ADR-0095 update 2026-12-10: only the starter confirms, and a PASS carries the starter's on-site photo.
        var photo = TechnicalEvidencePhotos.StoredUrl(EvidenceCloud, TechnicalEvidencePhotos.PublicIdFor(h.TechnicalId, Guid.NewGuid()));
        var notStarter = await Assert.ThrowsAsync<ForbiddenException>(() =>
            h.Send(new ConfirmPoiCheckCameraCommand(run.Id, h.OtherTechnicalId, true, "Camera OK", photo)));
        Assert.Equal(PoiCheckRunCodes.StarterOnly, notStarter.Code);

        var confirmed = await h.Send(new ConfirmPoiCheckCameraCommand(run.Id, h.TechnicalId, true, "Camera OK", photo));
        Assert.Equal(PoiCheckRunResults.Pass, confirmed.Result);
        Assert.Equal(photo, confirmed.PhotoRef);
        Assert.Equal("Tech", confirmed.StartedByName);

        Assert.Equal(photo, await h.Database.ScalarAsync<string>(
            $"SELECT PhotoRef FROM dbo.PoiCheckRuns WHERE Id = '{run.Id}';"));
        Assert.Equal(h.TechnicalId, await h.Database.ScalarAsync<Guid>(
            $"SELECT CameraConfirmedByUserId FROM dbo.PoiCheckRuns WHERE Id = '{run.Id}';"));
        var method = await h.Database.ScalarAsync<string>(
            $"SELECT VerificationMethod FROM dbo.PoiVerificationRecords WHERE ProposalRevisionId = '{h.RevisionId}';");
        Assert.Equal(PoiVerificationMethods.RobotRun, method);
        Assert.Equal([photo], TechnicalEvidencePhotos.Read(await h.Database.ScalarAsync<string>(
            $"SELECT EvidencePhotoUrlsJson FROM dbo.PoiVerificationRecords WHERE ProposalRevisionId = '{h.RevisionId}';")));

        var history = await h.Send(new ListPoiRevisionCheckRunsQuery(h.RevisionId));
        var listed = Assert.Single(history.Runs);
        Assert.Equal("Tech", listed.StartedByName);
        Assert.Equal(photo, listed.PhotoRef);
    }

    /// <summary>
    /// ADR-0094 update 2026-12-20 (robot amr_02, 20/12 17:35): fleet_service restarted the bridge right after a map load,
    /// while that bridge had just taken a StartNav. Nav2 came up but no answer was sent, and the command stayed "Đang bật..."
    /// for 330 s, refusing the initial pose. Now the restarted bridge's stream gets the same command and its answer closes it.
    /// </summary>
    [SchemaV11Fact]
    public async Task StartNav_TakenByABridgeThatRestarted_IsRedeliveredToTheNewStream_AndItsAnswerClosesIt()
    {
        await using var h = await Harness.Create();
        var nav = await h.Send(new SetRobotNavCommand(h.RobotId, h.TechnicalId, true));
        var oldStream = Guid.NewGuid();
        var first = await h.Send(new PollRobotCommandCommand(RobotCode, oldStream));
        Assert.Equal(nav.CommandId, first.Command!.Id);
        var deliveredAt = await h.Database.ScalarAsync<DateTimeOffset>($"SELECT DeliveredAt FROM dbo.RobotCommands WHERE Id = '{nav.CommandId}';");

        var newStream = Guid.NewGuid();
        var again = await h.Send(new PollRobotCommandCommand(RobotCode, newStream));
        Assert.NotNull(again.Command);
        Assert.Equal(nav.CommandId, again.Command!.Id);
        Assert.Equal(RobotCommandKinds.StartNav, again.Command.Kind);
        Assert.Equal(newStream, await h.Database.ScalarAsync<Guid>($"SELECT DeliveredStreamId FROM dbo.RobotCommands WHERE Id = '{nav.CommandId}';"));
        // The answer window still counts from the first delivery.
        Assert.Equal(deliveredAt, await h.Database.ScalarAsync<DateTimeOffset>($"SELECT DeliveredAt FROM dbo.RobotCommands WHERE Id = '{nav.CommandId}';"));

        await h.Send(new ReportCommandResultCommand(RobotCode, nav.CommandId, null, newStream,
            CommandResultPhases.Accepted, null, null, h.Now));
        await h.Send(new ReportCommandResultCommand(RobotCode, nav.CommandId, null, newStream,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, h.Now,
            new MapLoadResultPayload(null, null, null, null, null, NavActive: true)));

        Assert.Equal(RobotCommandStates.Arrived, await h.Database.ScalarAsync<string>($"SELECT State FROM dbo.RobotCommands WHERE Id = '{nav.CommandId}';"));
        Assert.True(await h.Database.ScalarAsync<bool>($"SELECT NavActive FROM dbo.Robots WHERE Id = '{h.RobotId}';"));
        var robot = (await h.Send(new ListPhysicalRobotsQuery(true))).Single(r => r.Id == h.RobotId);
        Assert.Null(robot.OpenNavCommandKind);
    }

    /// <summary>
    /// The same bridge rotated its stream (uncertain report) while it ran a StartNav: the command is redelivered to the new
    /// stream, the bridge ignores the id it has seen and answers on the stream it took it on. That answer is accepted; a
    /// different second TERMINAL is still a conflict. Other kinds keep the exact-stream rule (FleetCommandsHttpTests).
    /// </summary>
    [SchemaV11Fact]
    public async Task StartNav_AnsweredOnTheStreamThatTookIt_AfterRedelivery_IsAccepted_OnlyOnce()
    {
        await using var h = await Harness.Create();
        var nav = await h.Send(new SetRobotNavCommand(h.RobotId, h.TechnicalId, true));
        var takenOn = Guid.NewGuid();
        await h.Send(new PollRobotCommandCommand(RobotCode, takenOn));
        await h.Send(new ReportCommandResultCommand(RobotCode, nav.CommandId, null, takenOn,
            CommandResultPhases.Accepted, null, null, h.Now));
        var rotated = Guid.NewGuid();
        Assert.Equal(nav.CommandId, (await h.Send(new PollRobotCommandCommand(RobotCode, rotated))).Command!.Id);

        var ack = await h.Send(new ReportCommandResultCommand(RobotCode, nav.CommandId, null, takenOn,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, h.Now,
            new MapLoadResultPayload(null, null, null, null, null, NavActive: true)));
        Assert.Equal(RobotCommandStates.Arrived, ack.CommandState);

        var conflict = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ReportCommandResultCommand(RobotCode,
            nav.CommandId, null, rotated, CommandResultPhases.Terminal, RobotCommandStates.Failed, "NAV_TIMEOUT", h.Now,
            new MapLoadResultPayload(null, null, null, null, null, NavActive: false))));
        Assert.Equal("RESULT_CONFLICT", conflict.Code);
        Assert.True(await h.Database.ScalarAsync<bool>($"SELECT NavActive FROM dbo.Robots WHERE Id = '{h.RobotId}';"));
        // Once closed, the robot shows no open nav command and nothing is redelivered.
        Assert.Null((await h.Send(new ListPhysicalRobotsQuery(true))).Single(r => r.Id == h.RobotId).OpenNavCommandKind);
    }

    /// <summary>ADR-0094 update 2026-12-16: Nav2 is on without a position; the run is refused until the initial pose is set.</summary>
    [SchemaV11Fact]
    public async Task PoiCheckRun_BeforeTheRobotHasAPosition_Is409NotLocalized_AndStartsAfterIt()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();
        h.PushTelemetryWithoutPose();

        var refused = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId)));
        Assert.Equal("NOT_LOCALIZED", refused.Code);
        var preview = await h.Send(new ListPoiRevisionCheckRunsQuery(h.RevisionId));
        Assert.Equal((false, "NOT_LOCALIZED"), (preview.CanStart, preview.BlockerCode));
        Assert.Equal(0, await h.Database.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.PoiCheckRuns;"));

        h.PushHealthyTelemetry();
        Assert.Equal(PoiCheckRunStatuses.Queued, (await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId))).Status);
    }

    /// <summary>
    /// 16/12/2026: the team checks a POI by driving the robot to it, so the robot's head POIs carry the revision under
    /// check (before it has passed) while the run is open, and drop it again when the run is cancelled.
    /// </summary>
    [SchemaV11Fact]
    public async Task HeadPois_CarryThePoiUnderCheck_WhileTheRunIsOpen()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();

        var before = await h.Send(new GetRobotHeadPoisQuery(RobotCode));
        Assert.Equal(RobotHeadPoiSources.Map, before.Source);
        Assert.Empty(before.Pois); // submitted, not verified yet

        var run = await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId));
        var during = await h.Send(new GetRobotHeadPoisQuery(RobotCode));
        Assert.Equal(RobotHeadPoiSources.Map, during.Source);
        var poi = Assert.Single(during.Pois);
        Assert.Equal(("Cổng chính", "FRONT"), (poi.Name, poi.CameraPreset));
        Assert.Equal((1.0, 2.0), (poi.X, poi.Y));

        await h.Send(new CancelPoiCheckRunCommand(run.Id, h.TechnicalId));
        Assert.Empty((await h.Send(new GetRobotHeadPoisQuery(RobotCode))).Pois);
    }

    /// <summary>An arrived run waiting for the on-site answer still turns the head; after a PASS the POI stays as verified.</summary>
    [SchemaV11Fact]
    public async Task HeadPois_KeepThePoiUnderCheck_AfterArrival_AndAsVerifiedAfterPass()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();

        var run = await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId));
        h.PushHealthyTelemetry();
        var polled = await h.Send(new PollRobotCommandCommand(RobotCode, h.StreamId));
        Assert.NotNull(polled.Command);
        await h.Send(new ReportCommandResultCommand(RobotCode, polled.Command!.Id, null, h.StreamId,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, h.Now,
            ArrivedPose: new CommandArrivedPose(1.3, 2.0, 10.0, "map", h.MapVersionId)));
        Assert.Equal(PoiCheckRunStatuses.Arrived, (await h.Send(new GetPoiCheckRunQuery(run.Id))).Status);
        Assert.Single((await h.Send(new GetRobotHeadPoisQuery(RobotCode))).Pois);

        var photo = TechnicalEvidencePhotos.StoredUrl(EvidenceCloud, TechnicalEvidencePhotos.PublicIdFor(h.TechnicalId, Guid.NewGuid()));
        var confirmed = await h.Send(new ConfirmPoiCheckCameraCommand(run.Id, h.TechnicalId, true, "Camera OK", photo));
        Assert.Equal(PoiCheckRunResults.Pass, confirmed.Result);
        var verified = Assert.Single((await h.Send(new GetRobotHeadPoisQuery(RobotCode))).Pois);
        Assert.Equal("Cổng chính", verified.Name);
    }

    [SchemaV11Fact]
    public async Task CancellingAPoiCheck_WhileTheRobotReports_WaitsWithoutHoldingTheRun()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();
        var run = await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId));
        h.PushHealthyTelemetry();
        var command = (await h.Send(new PollRobotCommandCommand(RobotCode, h.StreamId))).Command!;

        await LockOrder.AssertWaitsWithoutHoldingAsync(h.Database.ConnectionString, LockOrder.Command(command.Id), LockOrder.Row("PoiCheckRuns", run.Id),
            () => h.Send(new CancelPoiCheckRunCommand(run.Id, h.TechnicalId)));

        Assert.Equal(PoiCheckRunStatuses.Cancelled, (await h.Send(new GetPoiCheckRunQuery(run.Id))).Status);
    }

    [SchemaV11Fact]
    public async Task AnUnloadResult_WhileMappingHoldsTheRobot_WaitsWithoutHoldingTheCommand()
    {
        await using var h = await Harness.Create();
        var version = (await h.Send(new ListPhysicalRobotsQuery(true))).Single(robot => robot.Id == h.RobotId).ConfigVersion;
        await h.Send(new ChangePhysicalRobotMapAssignmentCommand(h.RobotId, h.TechnicalId, Guid.NewGuid(), version, null));
        var unload = (await h.Send(new PollRobotCommandCommand(RobotCode, h.StreamId))).Command!;
        Assert.Equal((RobotCommandKinds.LoadMap, (Guid?)null), (unload.Kind, unload.MapVersionId));

        await LockOrder.AssertWaitsWithoutHoldingAsync(h.Database.ConnectionString, LockOrder.RobotDeployment(h.RobotId), LockOrder.Command(unload.Id),
            () => h.Send(new ReportCommandResultCommand(RobotCode, unload.Id, null, h.StreamId, CommandResultPhases.Terminal,
                RobotCommandStates.Arrived, null, h.Now)));

        Assert.Equal("UNASSIGNED", (await h.Send(new ListPhysicalRobotsQuery(true))).Single(robot => robot.Id == h.RobotId).MapLoad!.State);
    }

    [SchemaV11Fact]
    public async Task PoiCheckRun_OutOfTolerance_BecomesDeviatedFail()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();

        var run = await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId));
        h.PushHealthyTelemetry();
        var polled = await h.Send(new PollRobotCommandCommand(RobotCode, h.StreamId));
        Assert.NotNull(polled.Command);

        await h.Send(new ReportCommandResultCommand(RobotCode, polled.Command!.Id, null, h.StreamId,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, h.Now,
            ArrivedPose: new CommandArrivedPose(1.8, 2.0, 0.0, "map", h.MapVersionId))); // 0.8 m > 0.7 m (ADR-0098)

        var deviated = await h.Send(new GetPoiCheckRunQuery(run.Id));
        Assert.Equal(PoiCheckRunStatuses.Deviated, deviated.Status);
        Assert.Equal(PoiCheckRunResults.Fail, deviated.Result);
        Assert.Equal(PoiArrivalEvaluator.PoseDeviationCode, deviated.FailureCode);
    }

    [SchemaV11Fact]
    public async Task PoiCheckRun_MapMismatch_BecomesFailedWithMapMismatch()
    {
        await using var h = await Harness.Create();
        await h.EnableNavAsync();

        var run = await h.Send(new StartPoiCheckRunCommand(h.RevisionId, h.TechnicalId));
        h.PushHealthyTelemetry();
        var polled = await h.Send(new PollRobotCommandCommand(RobotCode, h.StreamId));
        Assert.NotNull(polled.Command);

        await h.Send(new ReportCommandResultCommand(RobotCode, polled.Command!.Id, null, h.StreamId,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, h.Now,
            ArrivedPose: new CommandArrivedPose(1.0, 2.0, 0.0, "odom", h.MapVersionId)));

        var failed = await h.Send(new GetPoiCheckRunQuery(run.Id));
        Assert.Equal(PoiCheckRunStatuses.Failed, failed.Status);
        Assert.Equal(PoiCheckRunResults.Fail, failed.Result);
        Assert.Equal(PoiArrivalEvaluator.MapMismatchCode, failed.FailureCode);
    }

    private sealed class Harness : IAsyncDisposable
    {
        public SchemaV11Tests.TestDatabase Database { get; }
        public ServiceProvider Services { get; }
        public Guid TechnicalId { get; }
        public Guid OtherTechnicalId { get; }
        public Guid RobotId { get; }
        public Guid MapVersionId { get; }
        public string MapKey { get; }
        public Guid RevisionId { get; }
        public Guid StreamId { get; } = Guid.NewGuid();
        public DateTimeOffset Now { get; } = new(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);

        private readonly IFleetTelemetryStore telemetry;

        private Harness(SchemaV11Tests.TestDatabase db, ServiceProvider services, Guid technicalId, Guid otherTechnicalId, Guid robotId,
            Guid mapVersionId, string mapKey, Guid revisionId)
        {
            Database = db;
            Services = services;
            TechnicalId = technicalId;
            OtherTechnicalId = otherTechnicalId;
            RobotId = robotId;
            MapVersionId = mapVersionId;
            MapKey = mapKey;
            RevisionId = revisionId;
            telemetry = services.GetRequiredService<IFleetTelemetryStore>();
        }

        public static async Task<Harness> Create()
        {
            var db = await SchemaV11Tests.TestDatabase.CreateAsync();
            var services = new ServiceCollection();
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = db.ConnectionString,
                ["FleetCommands:Enabled"] = "false",
                // ADR-0078: the on-site photo of a PASS is accepted only with Cloudinary configured.
                ["Cloudinary:CloudName"] = EvidenceCloud,
                ["Cloudinary:ApiKey"] = "123456789012345",
                ["Cloudinary:ApiSecret"] = "integration-cloudinary-secret"
            }).Build();
            services.AddLogging();
            services.AddApplication();
            services.AddInfrastructure(config);
            // After AddInfrastructure, which registers TimeProvider.System: the last registration wins. With the system clock
            // the telemetry received at Now is days old (> MaxTelemetryAge) and every GoTo poll refuses it as STREAM_NOT_CURRENT.
            services.AddSingleton<TimeProvider>(new FixedClock(new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero)));
            var provider = services.BuildServiceProvider();

            var techId = Guid.NewGuid();
            var otherTechId = Guid.NewGuid();
            var staffId = Guid.NewGuid();
            var robotId = Guid.NewGuid();
            await db.ExecuteAsync($"""
                INSERT INTO dbo.Users(Id, Username, NormalizedUsername, FullName, PasswordHash, IsActive, CreatedAt)
                VALUES ('{techId}', 'tech', 'TECH', 'Tech', 0x01, 1, '2026-12-09T10:00:00Z'),
                       ('{otherTechId}', 'tech2', 'TECH2', 'Tech Two', 0x01, 1, '2026-12-09T10:00:00Z'),
                       ('{staffId}', 'staff', 'STAFF', 'Staff', 0x01, 1, '2026-12-09T10:00:00Z');
                INSERT INTO dbo.UserRoles(UserId, Role) VALUES ('{techId}', 'TechnicalStaff'), ('{otherTechId}', 'TechnicalStaff'), ('{staffId}', 'Staff');
                """);

            async Task<T> SendInScope<T>(IRequest<T> request)
            {
                using var scope = provider.CreateScope();
                return await scope.ServiceProvider.GetRequiredService<ISender>().Send(request);
            }

            var reg = await SendInScope(new RegisterPhysicalRobotCommand(techId, new("AMR Check")));
            var actualRobotId = reg.Id;
            await db.ExecuteAsync($"UPDATE dbo.Robots SET RobotCode = '{RobotCode}' WHERE Id = '{actualRobotId}';");

            var zipBytes = MapPackageStamp.Stamp(BuildMapZip(), "main", 1);
            var map = await SendInScope(new CreateMapVersionCommand(techId, new CreateMapVersionRequest("main", "Khu A", Guid.NewGuid(), zipBytes)));

            var assignRobot = await SendInScope(new ListPhysicalRobotsQuery(true));
            var rv = assignRobot.Single(r => r.Id == actualRobotId).ConfigVersion;
            await SendInScope(new ChangePhysicalRobotMapAssignmentCommand(actualRobotId, techId, Guid.NewGuid(), rv, map.Id));
            var loadStream = Guid.NewGuid();
            var loadPoll = await SendInScope(new PollRobotCommandCommand(RobotCode, loadStream));
            Assert.NotNull(loadPoll.Command);
            Assert.Equal(RobotCommandKinds.LoadMap, loadPoll.Command!.Kind);
            await SendInScope(new ReportCommandResultCommand(RobotCode, loadPoll.Command.Id, null, loadStream,
                CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero)));

            // A POI is only prepared on a map version with a passing deployment check (MapPreparationEligibility).
            // Written in SQL as TourReadySqlTests does: a PASS through the command needs a live report after MapLoadedAt.
            await db.ExecuteAsync($"""
                INSERT dbo.MapDeploymentChecks(Id, MapVersionId, RobotId, PackageSha256, LocalizationPassed, DisplayPassed, EvidenceNote,
                    CheckedByUserId, RequestId, RequestHash, CheckedAt)
                SELECT NEWID(), map.Id, robot.Id, map.PackageSha256, 1, 1, N'Kiểm tra triển khai.', '{techId}', NEWID(),
                    HASHBYTES('SHA2_256', N'deployment-check'), '{provider.GetRequiredService<TimeProvider>().GetUtcNow():O}'
                FROM dbo.MapVersions map CROSS JOIN dbo.Robots robot WHERE map.Id = '{map.Id}' AND robot.Id = '{actualRobotId}';
                """);

            var poi = await SendInScope(new CreatePoiProposalCommand(staffId, new CreatePoiProposalRequest(
                Guid.NewGuid(),
                new PoiProposalDraft(map.Id, "Cổng chính", "Điểm đón", null, 1.0m, 2.0m, 0.0m, "FRONT"),
                new PoiNarrationDraft("Chào mừng."))));
            await SendInScope(new SubmitPoiProposalCommand(staffId, poi.Id, new SubmitPoiProposalRequest(
                Guid.NewGuid(), poi.CurrentRevision, poi.RowVersion)));

            return new Harness(db, provider, techId, otherTechId, actualRobotId, map.Id, map.MapKey, poi.Revision.Id);
        }

        public async Task EnableNavAsync()
        {
            var nav = await Send(new SetRobotNavCommand(RobotId, TechnicalId, true));
            var navStream = Guid.NewGuid();
            var polled = await Send(new PollRobotCommandCommand(RobotCode, navStream));
            Assert.NotNull(polled.Command);
            Assert.Equal(nav.CommandId, polled.Command!.Id);
            await Send(new ReportCommandResultCommand(RobotCode, nav.CommandId, null, navStream,
                CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, Now,
                new MapLoadResultPayload(null, null, null, null, null, NavActive: true)));
        }

        public void PushHealthyTelemetry() => PushTelemetry(2, new FleetPose(1.0, 2.0, 0.0, Now), localized: true);

        public void PushTelemetryWithoutPose() => PushTelemetry(1, null, localized: false);

        private void PushTelemetry(long seq, FleetPose? pose, bool localized)
        {
            var robot = new FleetRobotIdentity(RobotCode, "PHYSICAL", "AMR Check", false, MapKey, "map");
            var report = new FleetTelemetryReport(RobotCode, StreamId, seq, Now, MapKey, "map",
                pose, "IDLE", null, localized, localized, null, 95.0, NavActive: true);
            telemetry.ApplyAsync(new FleetTelemetrySnapshot(robot, report, Now), CancellationToken.None).GetAwaiter().GetResult();
        }

        public async Task<T> Send<T>(IRequest<T> request)
        {
            using var scope = Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<ISender>().Send(request);
        }

        private static byte[] BuildMapZip()
        {
            using var ms = new MemoryStream();
            using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            {
                var yaml = zip.CreateEntry("map.yaml");
                using (var w = new StreamWriter(yaml.Open(), new UTF8Encoding(false)))
                    w.Write("image: map.pgm\nmode: trinary\nresolution: 0.05\norigin: [-1.0, -1.0, 0.0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\n");
                var pgm = zip.CreateEntry("map.pgm");
                using var bw = new BinaryWriter(pgm.Open());
                bw.Write(Encoding.ASCII.GetBytes("P5\n200 200\n255\n"));
                // 254 = free (negate 0): an all-zero image is every cell occupied, which POI validation refuses.
                bw.Write(Enumerable.Repeat((byte)254, 200 * 200).ToArray());
            }
            return ms.ToArray();
        }

        public async ValueTask DisposeAsync()
        {
            await Services.DisposeAsync();
            await Database.DisposeAsync();
        }

        private sealed class FixedClock(DateTimeOffset now) : TimeProvider
        {
            public override DateTimeOffset GetUtcNow() => now;
        }
    }
}
