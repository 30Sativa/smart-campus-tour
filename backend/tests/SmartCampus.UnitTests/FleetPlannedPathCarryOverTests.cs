using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.UnitTests;

public sealed class FleetPlannedPathCarryOverTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 2, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Stream = Guid.Parse("90eb5a67-dfea-48b0-aea1-ef3ed6d98695");
    private static readonly Guid Leg = Guid.Parse("3f2c8a51-6d4e-4b7a-9c1d-2e5f8a7b6c90");
    private static readonly FleetPlannedPath Path = new(Now, [new FleetPathPoint(0, 0), new FleetPathPoint(2, 0)]);

    [Fact]
    public void AReportWithoutAPathKeepsTheHeldPathOnTheSameNavigatingLeg()
    {
        var first = Snapshot(1, Path);
        var second = FleetPlannedPathCarryOver.Apply(first, Snapshot(2, null));
        var third = FleetPlannedPathCarryOver.Apply(second, Snapshot(3, null));

        Assert.Null(third.Report.PlannedPath);
        Assert.Same(Path, third.PlannedPath);
        // The carried path keeps its own capturedAt, so it still goes stale when the robot stops sending it.
        Assert.Equal(Now, third.PlannedPath!.CapturedAt);
    }

    [Fact]
    public void AReportWithAPathReplacesTheHeldOne()
    {
        var replan = new FleetPlannedPath(Now.AddSeconds(1), [new FleetPathPoint(1, 0), new FleetPathPoint(2, 1)]);

        var next = FleetPlannedPathCarryOver.Apply(Snapshot(1, Path), Snapshot(2, replan));

        Assert.Same(replan, next.PlannedPath);
        Assert.Null(next.CarriedPlannedPath);
    }

    [Fact]
    public void ThePathIsDroppedWhenTheStreamLegOrNavigatingChanges()
    {
        var held = Snapshot(1, Path);

        Assert.Null(FleetPlannedPathCarryOver.Apply(held, Snapshot(2, null, leg: Guid.NewGuid())).PlannedPath);
        Assert.Null(FleetPlannedPathCarryOver.Apply(held, Snapshot(2, null, status: "ARRIVED")).PlannedPath);
        Assert.Null(FleetPlannedPathCarryOver.Apply(held, Snapshot(1, null, stream: Guid.NewGuid())).PlannedPath);
        Assert.Null(FleetPlannedPathCarryOver.Apply(Snapshot(1, Path, status: "UNKNOWN"), Snapshot(2, null)).PlannedPath);
        Assert.Null(FleetPlannedPathCarryOver.Apply(null, Snapshot(1, null)).PlannedPath);
    }

    [Fact]
    public void ARetriedReportStillComparesEqualToTheStoredOne()
    {
        var stored = FleetPlannedPathCarryOver.Apply(Snapshot(1, Path), Snapshot(2, null));

        Assert.Equal(FleetTelemetryTransition.Duplicate,
            FleetTelemetryOrderingPolicy.Decide(stored, Snapshot(2, null), new HashSet<Guid>()));
    }

    private static FleetTelemetrySnapshot Snapshot(long seq, FleetPlannedPath? path, Guid? leg = null,
        string status = "NAVIGATING", Guid? stream = null)
    {
        var robot = new FleetRobotIdentity("robot_01", "PHYSICAL", null, false, "campus-v1", "map");
        var report = new FleetTelemetryReport("robot_01", stream ?? Stream, seq, Now.AddSeconds(seq), "campus-v1", "map",
            null, status, leg ?? Leg, null, null, null, null, path);
        return new FleetTelemetrySnapshot(robot, report, Now.AddSeconds(seq));
    }
}
