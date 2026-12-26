using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;
using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.RecordMapDeployment;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Domain.Entities;

namespace SmartCampus.IntegrationTests;

public sealed partial class RobotIntegritySqlTests
{
    [SchemaV11Fact]
    public async Task RobotSelfLoadMap_Assign_Poll_ResultArrived_DeploymentCheckPass_AndRobotPackageAuth()
    {
        await using var h = await Harness.Create();
        var map1 = await h.Send(new CreateMapVersionCommand(h.TechnicalId, new("pilot", "Pilot", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("v1-load"), "pilot", 1))));
        var robot = await h.Robot(First);

        // 1. Assign map1 -> enqueues a PENDING LoadMap command.
        await h.Send(new ChangePhysicalRobotMapAssignmentCommand(
            robot.Id, h.TechnicalId, Guid.NewGuid(), robot.ConfigVersion, map1.Id));

        Guid firstCmdId;
        await using (var db = h.Context())
        {
            var open = await db.RobotCommands.AsNoTracking().SingleAsync(c => c.RobotId == robot.Id && c.IsOpen);
            Assert.Equal(RobotCommandKinds.LoadMap, open.Kind);
            Assert.Equal(RobotCommandPurposes.LoadMap, open.Purpose);
            Assert.Null(open.TourId);
            Assert.Equal(map1.Id, open.MapVersionId);
            Assert.Equal(RobotCommandStates.Pending, open.State);
            firstCmdId = open.Id;
        }

        // 2. Reassign to a second map while LoadMap is still open -> old command CANCELLED, new command PENDING.
        var map2 = await h.Send(new CreateMapVersionCommand(h.TechnicalId, new("pilot", "Pilot", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("v2-load"), "pilot", 1))));
        robot = await h.Robot(First);
        await h.Send(new ChangePhysicalRobotMapAssignmentCommand(
            robot.Id, h.TechnicalId, Guid.NewGuid(), robot.ConfigVersion, map2.Id));
        var rowVersionAfterAssign = (await h.Robot(First)).RowVersion;

        await using (var db = h.Context())
        {
            var cancelled = await db.RobotCommands.AsNoTracking().SingleAsync(c => c.Id == firstCmdId);
            Assert.Equal(RobotCommandStates.Cancelled, cancelled.State);
            Assert.False(cancelled.IsOpen);
            var open = await db.RobotCommands.AsNoTracking().SingleAsync(c => c.RobotId == robot.Id && c.IsOpen);
            Assert.Equal(map2.Id, open.MapVersionId);
        }

        // 3. Robot downloads only its assigned map (map2 OK; PilotMap -> ForbiddenException / 403).
        var pkg = await h.Send(new GetMapPackageQuery(map2.Id, First));
        Assert.Equal(map2.PackageSha256, pkg.Sha256);
        await Assert.ThrowsAsync<ForbiddenException>(() => h.Send(new GetMapPackageQuery(h.PilotMap.Id, First)));

        // 4. Robot polls -> receives LoadMap; reports ARRIVED -> updates RobotMapLoads without changing Robots.RowVersion.
        var stream = Guid.NewGuid();
        var polled = await h.Send(new PollRobotCommandCommand(First, stream));
        Assert.NotNull(polled.Command);
        Assert.Equal(RobotCommandKinds.LoadMap, polled.Command!.Kind);
        Assert.Equal(map2.Id, polled.Command.MapVersionId);

        var ack = await h.Send(new ReportCommandResultCommand(
            First, polled.Command.Id, null, stream, CommandResultPhases.Terminal, RobotCommandStates.Arrived, null,
            DateTimeOffset.UtcNow, new MapLoadResultPayload(map2.Id, map2.PackageSha256, map2.MapKey, map2.FrameId, true)));
        Assert.True(ack.Accepted);
        Assert.Equal(RobotCommandStates.Arrived, ack.CommandState);
        Assert.Equal(rowVersionAfterAssign, (await h.Robot(First)).RowVersion);

        // 5. Telemetry after MapLoadedAt -> Deployment check PASS with LocalizationPassed only.
        await RobotReadinessTestSupport.ReportAsync(h.Services, First, map2.MapKey, map2.FrameId, DateTimeOffset.UtcNow.AddSeconds(1));
        var check = await h.Send(new RecordMapDeploymentCommand(
            h.TechnicalId, map2.Id, new(Guid.NewGuid(), First, map2.PackageSha256, true, "Định vị chính xác.")));
        Assert.True(check.Passed);
        Assert.True(check.DisplayPassed);
    }

    [SchemaV11Fact]
    public async Task RobotCommands_PurposeTourCheckConstraint_EnforcesTourIdNullability()
    {
        await using var h = await Harness.Create();
        var robot = await h.Robot(First);

        // Purpose = TOUR with NULL TourId must fail CHECK constraint.
        await Assert.ThrowsAsync<SqlException>(() => h.Database.ExecuteAsync($"""
            INSERT dbo.RobotCommands (Id, RobotId, Purpose, TourId, LegId, LegKind, Kind, State, IsOpen, IssuedAt)
            VALUES ('{Guid.NewGuid():D}', '{robot.Id:D}', 'TOUR', NULL, NULL, NULL, 'LoadMap', 'PENDING', 1, SYSDATETIMEOFFSET());
            """));
    }

    [SchemaV11Fact]
    public async Task RobotSelfLoadMap_MismatchedTelemetryRejected_PollStillReturnsLoadMap()
    {
        await using var h = await Harness.Create();
        var beteaV1 = await h.Send(new CreateMapVersionCommand(h.TechnicalId, new("betea", "Betea", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("betea-1"), "betea", 1))));
        var beteaV2 = await h.Send(new CreateMapVersionCommand(h.TechnicalId, new("betea", "Betea", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("betea-2"), "betea", 1))));
        Assert.Equal("betea-v2", beteaV2.MapKey);

        var robot = await h.Robot(First);
        await h.Send(new ChangePhysicalRobotMapAssignmentCommand(
            robot.Id, h.TechnicalId, Guid.NewGuid(), robot.ConfigVersion, beteaV2.Id));

        // Telemetry sent with old map tang-1-khu-1-v1 is rejected with MAP_CONTEXT_MISMATCH.
        var stream = Guid.NewGuid();
        var identity = new SmartCampus.Application.Common.Abstractions.FleetSync.FleetRobotIdentity(
            First, "PHYSICAL", null, false, beteaV2.MapKey, beteaV2.FrameId);
        var report = new SmartCampus.Application.Common.Abstractions.FleetSync.FleetTelemetryReport(
            First, stream, 1, DateTimeOffset.UtcNow, "tang-1-khu-1-v1", "map",
            null, "UNKNOWN", null, null, null, null, null);
        var rejected = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new SyncFleetTelemetry(
            identity, report, new byte[32], IsConnectionConfirmedForCredential: true)));
        Assert.Equal("MAP_CONTEXT_MISMATCH", rejected.Code);

        // Status message tells Technical Staff the robot is waiting to self-load instead of asking to edit MapKey/FrameId.
        var statuses = await h.Send(new ListPhysicalRobotsQuery(false));
        var status = Assert.Single(statuses, r => r.RobotCode == First);
        Assert.Equal(FleetConnectionStatus.WrongMap, status.ConnectionStatus);
        Assert.Equal(
            "Robot đang chạy bản đồ tang-1-khu-1-v1, chờ robot tự nạp betea-v2. Bấm Nạp lại nếu quá 10 phút.",
            status.LastRejectedReport?.Message);

        // Poll still succeeds despite rejected telemetry and delivers LoadMap(betea-v2).
        var polled = await h.Send(new PollRobotCommandCommand(First, stream));
        Assert.NotNull(polled.Command);
        Assert.Equal(RobotCommandKinds.LoadMap, polled.Command!.Kind);
        Assert.Equal(beteaV2.Id, polled.Command.MapVersionId);
        Assert.Equal("betea-v2", polled.Command.MapKey);
    }
}
