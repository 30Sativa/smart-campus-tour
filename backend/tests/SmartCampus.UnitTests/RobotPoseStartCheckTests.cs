using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>
/// ADR-0100 update (17/12/2026): a Tour starts only when the robot reports a map pose on the route's map in the last
/// 30 s, and the robot's last saved pose is offered back only for its assigned map version.
/// </summary>
public sealed class RobotPoseStartCheckTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 1, 30, 0, TimeSpan.Zero);

    private static FleetTelemetrySnapshot Snapshot(FleetPose? pose, DateTimeOffset receivedAt) => new(
        new FleetRobotIdentity("amr_01", "PHYSICAL", null, false, "room-a-v1", "map"),
        new FleetTelemetryReport("amr_01", Guid.NewGuid(), 1, receivedAt, "room-a-v1", "map", pose, "IDLE", null, true, true, null, 80),
        receivedAt);

    [Fact]
    public void APoseReceivedAndSampledInTheLast30Seconds_Counts()
    {
        Assert.True(TourStartPreflight.HasRecentPose(Snapshot(new FleetPose(1, 2, 0, Now.AddSeconds(-1)), Now.AddSeconds(-1)), Now));
        Assert.True(TourStartPreflight.HasRecentPose(Snapshot(new FleetPose(1, 2, 0, Now.AddSeconds(-30)), Now.AddSeconds(-30)), Now));
    }

    [Fact]
    public void NoPose_OrAPoseOlderThan30Seconds_DoesNotCount()
    {
        Assert.False(TourStartPreflight.HasRecentPose(Snapshot(null, Now), Now));
        // AMCL stopped updating: the TF sample is old even though reports keep arriving.
        Assert.False(TourStartPreflight.HasRecentPose(Snapshot(new FleetPose(1, 2, 0, Now.AddSeconds(-31)), Now), Now));
        Assert.False(TourStartPreflight.HasRecentPose(Snapshot(new FleetPose(1, 2, 0, Now), Now.AddSeconds(-31)), Now));
    }

    [Fact]
    public void Start_IsRefusedWithRobotNoPose_OnlyWhenTheMissingPoseIsTheOnlyPrecondition()
    {
        const string pose = TourStartPreflight.RobotHasPoseCheck, transport = TourStartPreflight.TransportCheck;
        Assert.Equal("ROBOT_NO_POSE", TourStartPreflight.StartRefusalCode([pose]));
        Assert.Equal("ROBOT_NO_POSE", TourStartPreflight.StartRefusalCode([pose, transport]));
        Assert.Equal(TourStartPreflight.FailedCode, TourStartPreflight.StartRefusalCode([pose, "robotLocalized", transport]));
        Assert.Equal(TourStartPreflight.FailedCode, TourStartPreflight.StartRefusalCode(["robotLocalized"]));
        Assert.Equal(TourStartPreflight.TransportDisabledCode, TourStartPreflight.StartRefusalCode([transport]));
        Assert.Equal("Robot chưa có vị trí trên bản đồ. Technical Staff bật dẫn đường và đặt vị trí ban đầu ở trang Robot.",
            TourStartPreflight.RobotNoPoseMessage);
    }

    [Fact]
    public void TheSavedPose_IsOfferedOnlyForTheAssignedMapVersion()
    {
        var mapId = Guid.NewGuid();
        var robot = new Robot { Id = Guid.NewGuid(), RobotCode = "amr_01", SourceType = "PHYSICAL", AssignedMapVersionId = mapId };
        Assert.Null(RobotSavedPose.ForAssignedMap(robot));

        robot.LastSavedPoseJson = RobotSavedPose.Serialize(new FleetSavedPose(1.25, -0.5, 45, mapId, Now));
        robot.LastSavedPoseAt = Now;
        Assert.Equal(new FleetSavedPose(1.25, -0.5, 45, mapId, Now), RobotSavedPose.ForAssignedMap(robot));

        robot.AssignedMapVersionId = Guid.NewGuid();
        Assert.Null(RobotSavedPose.ForAssignedMap(robot));
        robot.AssignedMapVersionId = mapId;
        robot.LastSavedPoseJson = "{not json";
        Assert.Null(RobotSavedPose.ForAssignedMap(robot));
    }

    [Fact]
    public void AReportedSavedPose_IsStoredOnlyWhenValid()
    {
        var skew = TimeSpan.FromSeconds(5);
        var map = Guid.NewGuid();
        Assert.True(RobotSavedPose.IsValid(new FleetSavedPose(1, 2, -170, map, Now.AddMinutes(-1)), Now, skew));
        Assert.False(RobotSavedPose.IsValid(new FleetSavedPose(double.NaN, 2, 0, map, Now), Now, skew));
        Assert.False(RobotSavedPose.IsValid(new FleetSavedPose(1, 2, 400, map, Now), Now, skew));
        Assert.False(RobotSavedPose.IsValid(new FleetSavedPose(1, 2, 0, Guid.Empty, Now), Now, skew));
        Assert.False(RobotSavedPose.IsValid(new FleetSavedPose(1, 2, 0, map, Now.AddMinutes(1)), Now, skew));
        Assert.False(RobotSavedPose.IsValid(new FleetSavedPose(1, 2, 0, map, Now.ToOffset(TimeSpan.FromHours(7))), Now, skew));
    }
}
