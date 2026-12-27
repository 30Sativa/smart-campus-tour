using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>What changes together when a robot gets another map or gives its map up, whoever asked for it.</summary>
public sealed class RobotMapChangeTests
{
    private static readonly DateTimeOffset At = new(2026, 12, 27, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid Actor = Guid.NewGuid();

    private static Robot OnAMap() => new()
    {
        AssignedMapVersionId = Guid.NewGuid(), AssignedAreaKey = "old", MapAssignedAt = At.AddDays(-1), MapAssignedByUserId = Guid.NewGuid(),
        LastSavedPoseJson = "{}", LastSavedPoseAt = At.AddHours(-1), IsDispatchEnabled = true, ConfigVersion = 7
    };

    [Fact]
    public void ANewMap_DropsTheSavedPose_StopsDispatch_AndRaisesTheConfigVersion()
    {
        var (robot, map) = (OnAMap(), new MapVersion { Id = Guid.NewGuid(), AreaKey = "new" });
        robot.ChangeMap(map, Actor, At);
        Assert.Equal((map.Id, "new", At, Actor), (robot.AssignedMapVersionId, robot.AssignedAreaKey, robot.MapAssignedAt, robot.MapAssignedByUserId));
        Assert.Equal((null, null, false, 8), (robot.LastSavedPoseJson, robot.LastSavedPoseAt, robot.IsDispatchEnabled, robot.ConfigVersion));
    }

    [Fact]
    public void NoMap_LeavesNoTraceOfAnAssignment()
    {
        var robot = OnAMap();
        robot.ChangeMap(null, Actor, At);
        Assert.Equal((null, null, null, null), (robot.AssignedMapVersionId, robot.AssignedAreaKey, robot.MapAssignedAt, robot.MapAssignedByUserId));
        Assert.Equal((null, null, false, 8), (robot.LastSavedPoseJson, robot.LastSavedPoseAt, robot.IsDispatchEnabled, robot.ConfigVersion));
    }

    [Fact]
    public void StopNav_ChangesOnlyARobotWhoseNavIsUp()
    {
        var robot = new Robot { NavActive = true };
        Assert.True(robot.StopNav(At));
        Assert.Equal((false, (DateTimeOffset?)At), (robot.NavActive, robot.NavChangedAt));
        Assert.False(robot.StopNav(At.AddMinutes(1)));
        Assert.Equal(At, robot.NavChangedAt);
    }
}
