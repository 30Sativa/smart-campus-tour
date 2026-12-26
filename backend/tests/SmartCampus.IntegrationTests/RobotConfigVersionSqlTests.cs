using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;
using SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Repositories;
using static SmartCampus.IntegrationTests.TourStartPreflightSqlTests;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0104: robot configuration writes compare and raise <c>dbo.Robots.ConfigVersion</c>; telemetry rewrites the row every
/// few seconds and must neither change it nor be needed by a dialog that stays open while Nav2 runs.
/// </summary>
public sealed class RobotConfigVersionSqlTests
{
    [SchemaV11Fact]
    public async Task TelemetryWrittenAHundredTimes_LeavesConfigVersion_AndTheDialogOpenedBeforeStillUnassigns()
    {
        await using var w = await World.Create();
        var opened = await RobotRow(w);
        var mapId = opened.AssignedMapVersionId!.Value;
        var savedFrom = w.Clock.GetUtcNow();

        for (var i = 0; i < 100; i++)
        {
            // Fleet Sync, then each telemetry column the bridge reports: navActive, lastSavedPose, bridge version.
            await w.Report();
            await using var db = w.H.Context();
            await new EfFleetRobotNavStateStore(db).TrySyncNavActiveAsync(TourReadySqlTests.Robot, i % 2 == 0, savedFrom.AddSeconds(i), CancellationToken.None);
            await new EfFleetRobotSavedPoseStore(db).TrySyncAsync(TourReadySqlTests.Robot,
                new FleetSavedPose(i * 0.1, 1.0, 0.0, mapId, savedFrom.AddSeconds(i)), CancellationToken.None);
            await new EfRobotBridgeVersionRecorder(db).RecordAsync(TourReadySqlTests.Robot, i % 2 == 0 ? "aaaaaaa" : "bbbbbbb", i,
                savedFrom.AddSeconds(i), CancellationToken.None);
        }

        var after = await RobotRow(w);
        Assert.False(after.RowVersion.AsSpan().SequenceEqual(opened.RowVersion), "The telemetry writes did not reach the robot row.");
        Assert.NotNull(after.LastSavedPoseJson);
        Assert.Equal("bbbbbbb", after.BridgeCommit);
        Assert.Equal(opened.ConfigVersion, after.ConfigVersion);

        // The Bỏ gán dialog opened before the 100 writes sends the version it showed, and still succeeds.
        var cleared = await w.H.Send(new ChangePhysicalRobotMapAssignmentCommand(opened.Id, w.H.TechnicalId, Guid.NewGuid(),
            opened.ConfigVersion, null));
        Assert.Null(cleared.AssignedMapVersionId);
        Assert.Equal(opened.ConfigVersion + 1, cleared.ConfigVersion);
        Assert.Equal(opened.ConfigVersion + 1, (await RobotRow(w)).ConfigVersion);
    }

    [SchemaV11Fact]
    public async Task TwoPeopleUnassignTheSameRobot_TheSecondGetsTheStaleCode()
    {
        await using var w = await World.Create();
        var opened = await RobotRow(w);

        var first = Capture(w.H.Send(new ChangePhysicalRobotMapAssignmentCommand(opened.Id, w.H.TechnicalId, Guid.NewGuid(),
            opened.ConfigVersion, null)));
        var second = Capture(w.H.Send(new ChangePhysicalRobotMapAssignmentCommand(opened.Id, w.H.TechnicalId, Guid.NewGuid(),
            opened.ConfigVersion, null)));
        var errors = new[] { await first, await second };

        // The robot deployment lock orders them: one clears the map, the other sees the raised version.
        Assert.Single(errors, error => error is null);
        var refused = Assert.IsType<ConflictException>(Assert.Single(errors, error => error is not null));
        Assert.Equal("ROBOT_MAP_ASSIGNMENT_STALE", refused.Code);
        var after = await RobotRow(w);
        Assert.Null(after.AssignedMapVersionId);
        Assert.Equal(opened.ConfigVersion + 1, after.ConfigVersion);
        await using var db = w.H.Context();
        Assert.Equal(1, await db.AuditLogs.CountAsync(audit => audit.RobotId == opened.Id && audit.Action == "ROBOT_MAP_CLEARED"));
    }

    [SchemaV11Fact]
    public async Task TwoStartsAtOnce_ClaimTheRobotOnce()
    {
        await using var w = await World.Create(enabled: true);
        var before = await RobotRow(w);

        var first = Capture(TourHappyPathSqlTests.Start(w));
        var second = Capture(TourHappyPathSqlTests.Start(w));
        var errors = new[] { await first, await second };

        Assert.Single(errors, error => error is null);
        Assert.IsType<ConflictException>(Assert.Single(errors, error => error is not null));
        var after = await RobotRow(w);
        Assert.Equal(w.H.TourId, after.CurrentTourId);
        // A claim is Tour state, not configuration: an open robot dialog stays valid.
        Assert.Equal(before.ConfigVersion, after.ConfigVersion);
    }

    [SchemaV11Fact]
    public async Task TwoToursClaimingOneRobotAtOnce_OnlyOneHoldsIt_WithoutTheRowVersion()
    {
        await using var w = await World.Create(enabled: true);
        var robot = await RobotRow(w);
        var now = w.Clock.GetUtcNow();

        // The guard is the claim's own condition (CurrentTourId IS NULL), on separate connections like two requests.
        await using var one = w.H.Context();
        await using var two = w.H.Context();
        var claims = await Task.WhenAll(
            new EfTourManagementRepository(one).TryClaimRobotAsync(robot.Id, w.H.TourId, now, CancellationToken.None),
            new EfTourManagementRepository(two).TryClaimRobotAsync(robot.Id, w.OtherTourId, now, CancellationToken.None));

        Assert.Single(claims, claimed => claimed);
        var after = await RobotRow(w);
        Assert.Equal(claims[0] ? w.H.TourId : w.OtherTourId, after.CurrentTourId);
        Assert.Equal(robot.ConfigVersion, after.ConfigVersion);
    }

    [SchemaV11Fact]
    public async Task ConfigurationChanges_RaiseTheVersion_AndAStaleOneIsRefused()
    {
        await using var w = await World.Create();
        var robot = await RobotRow(w);

        var renamed = await w.H.Send(new RenamePhysicalRobotCommand(robot.Id, w.H.TechnicalId,
            new(Guid.NewGuid(), robot.ConfigVersion, "Robot đổi tên")));
        Assert.Equal(robot.ConfigVersion + 1, renamed.ConfigVersion);
        var stale = await Assert.ThrowsAsync<ConflictException>(() => w.H.Send(new RenamePhysicalRobotCommand(robot.Id, w.H.TechnicalId,
            new(Guid.NewGuid(), robot.ConfigVersion, "Tên cũ"))));
        Assert.Equal("ROBOT_CONCURRENCY_CONFLICT", stale.Code);

        // Turning dispatch off works from any page and still marks the configuration as changed.
        await w.H.Send(new SmartCampus.Application.Features.Tours.Commands.SetRobotDispatch.SetRobotDispatchCommand(robot.Id, w.H.TechnicalId,
            new(Guid.NewGuid(), 1, false, "Dừng điều phối", null)));
        Assert.Equal(robot.ConfigVersion + 2, (await RobotRow(w)).ConfigVersion);
    }

    private static async Task<Robot> RobotRow(World w)
    {
        await using var db = w.H.Context();
        return await db.Robots.AsNoTracking().SingleAsync(robot => robot.RobotCode == TourReadySqlTests.Robot);
    }

    private static async Task<Exception?> Capture(Task task)
    {
        try { await task; return null; }
        catch (Exception error) { return error; }
    }
}
