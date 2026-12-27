using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.UnitTests.Support;

/// <summary>The latest accepted report per robot, set by the test.</summary>
internal sealed class TelemetryStub : IFleetTelemetryStore
{
    public List<FleetTelemetrySnapshot> Latest { get; } = [];

    /// <summary>The robot's one latest report: idle, localized and ready on <paramref name="mapKey"/> unless told otherwise.</summary>
    public void Hear(string robotCode, Guid stream, DateTimeOffset at, string mapKey, bool localized = true, string status = "IDLE")
    {
        Latest.RemoveAll(snapshot => snapshot.Robot.RobotCode == robotCode);
        Latest.Add(new FleetTelemetrySnapshot(new FleetRobotIdentity(robotCode, "PHYSICAL", null, false, mapKey, "map"),
            new FleetTelemetryReport(robotCode, stream, 1, at, mapKey, "map", null, status, null, localized, true, null, null), at));
    }

    public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) => throw new NotSupportedException();
    public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => Latest;
    public void RecordRejected(string robotCode, FleetRejectedReport report) { }
    public FleetRejectedReport? GetLatestRejected(string robotCode) => null;
}
