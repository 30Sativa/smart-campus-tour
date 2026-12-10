using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;

namespace SmartCampus.UnitTests;

public sealed class FleetSyncValidationTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 22, 1, 0, 0, TimeSpan.Zero);
    private static readonly FleetSyncSettings Settings = new(
        TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5),
        TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5));

    [Fact]
    public async Task Validate_AcceptsNullOrStalePoseWithoutInferringLocalizationOrReadiness()
    {
        var validator = new SyncFleetTelemetryValidator(Settings, new FixedTimeProvider(Now));
        var report = ValidReport(pose: new FleetPose(1, 2, 0, Now.AddHours(-1))) with
        {
            Localized = null,
            MotionReady = null
        };

        var result = await validator.ValidateAsync(new SyncFleetTelemetry(Identity(), report, new byte[32]));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(9007199254740992)]
    public async Task Validate_RejectsSequencesOutsideBrowserSafePositiveRange(long sequence)
    {
        var validator = new SyncFleetTelemetryValidator(Settings, new FixedTimeProvider(Now));
        var result = await validator.ValidateAsync(new SyncFleetTelemetry(Identity(), ValidReport() with { Seq = sequence }, new byte[32]));

        Assert.Contains(result.Errors, error => error.PropertyName == "Report.Seq");
    }

    [Fact]
    public async Task Validate_RejectsNonUtcOrStaleReportTimestamp()
    {
        var validator = new SyncFleetTelemetryValidator(Settings, new FixedTimeProvider(Now));
        var result = await validator.ValidateAsync(new SyncFleetTelemetry(Identity(),
            ValidReport() with { ReportedAt = Now.AddMinutes(-2) }, new byte[32]));

        Assert.Contains(result.Errors, error => error.PropertyName == "Report.ReportedAt");
    }

    [Fact]
    public async Task Validate_RejectsPoseObjectWithoutCaptureTimestamp()
    {
        var validator = new SyncFleetTelemetryValidator(Settings, new FixedTimeProvider(Now));
        var report = ValidReport(new FleetPose(1, 2, 0, DateTimeOffset.MinValue));

        var result = await validator.ValidateAsync(new SyncFleetTelemetry(Identity(), report, new byte[32]));

        Assert.Contains(result.Errors, error => error.PropertyName == "Report.Pose");
    }

    [Fact]
    public async Task Validate_AcceptsAPlannedPathWithinTheLimits()
    {
        var validator = new SyncFleetTelemetryValidator(Settings, new FixedTimeProvider(Now));
        var report = ValidReport() with { PlannedPath = Path(Now.AddSeconds(-1), 100) };

        var result = await validator.ValidateAsync(new SyncFleetTelemetry(Identity(), report, new byte[32]));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("one point")]
    [InlineData("101 points")]
    [InlineData("NaN")]
    [InlineData("beyond 10 km")]
    [InlineData("future")]
    [InlineData("not UTC")]
    public async Task Validate_RejectsAPlannedPathOutsideTheLimits(string fault)
    {
        var validator = new SyncFleetTelemetryValidator(Settings, new FixedTimeProvider(Now));
        var valid = Path(Now, 10);
        var path = fault switch
        {
            "one point" => Path(Now, 1),
            "101 points" => Path(Now, 101),
            "NaN" => valid with { Points = [.. valid.Points.Skip(1), new FleetPathPoint(double.NaN, 0)] },
            "beyond 10 km" => valid with { Points = [.. valid.Points.Skip(1), new FleetPathPoint(0, 10_001)] },
            "future" => Path(Now.AddSeconds(60), 10),
            _ => Path(Now.ToOffset(TimeSpan.FromHours(7)), 10)
        };

        var result = await validator.ValidateAsync(new SyncFleetTelemetry(Identity(),
            ValidReport() with { PlannedPath = path }, new byte[32]));

        Assert.Contains(result.Errors, error => error.PropertyName == "Report.PlannedPath");
    }

    [Fact]
    public void Ordering_ARetryWithAnEqualPlannedPathIsStillADuplicate()
    {
        var identity = Identity();
        var report = ValidReport() with { PlannedPath = Path(Now, 50) };
        var retry = report with { PlannedPath = Path(Now, 50) };
        var current = new FleetTelemetrySnapshot(identity, report, Now);

        Assert.NotSame(report.PlannedPath!.Points, retry.PlannedPath!.Points);
        Assert.Equal(FleetTelemetryTransition.Duplicate, FleetTelemetryOrderingPolicy.Decide(
            current, new FleetTelemetrySnapshot(identity, retry, Now), new HashSet<Guid>()));
        Assert.Equal(report.GetHashCode(), retry.GetHashCode());
        Assert.NotEqual(report, report with { PlannedPath = Path(Now, 49) });
    }

    private static FleetPlannedPath Path(DateTimeOffset capturedAt, int points) => new(capturedAt,
        Enumerable.Range(0, points).Select(index => new FleetPathPoint(index * 0.5, -index * 0.25)).ToArray());

    private static FleetRobotIdentity Identity() => new("robot_01", "PHYSICAL", null, false);

    private static FleetTelemetryReport ValidReport(FleetPose? pose = null) => new(
        "robot_01", Guid.NewGuid(), 1, Now, "campus-v1", "map", pose, "IDLE", null,
        null, null, null, null);

    private sealed class FixedTimeProvider(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
