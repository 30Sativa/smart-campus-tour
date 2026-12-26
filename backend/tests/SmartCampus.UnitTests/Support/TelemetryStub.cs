using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.UnitTests.Support;

/// <summary>The latest accepted report per robot, set by the test.</summary>
internal sealed class TelemetryStub : IFleetTelemetryStore
{
    public List<FleetTelemetrySnapshot> Latest { get; } = [];
    public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) => throw new NotSupportedException();
    public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => Latest;
    public void RecordRejected(string robotCode, FleetRejectedReport report) { }
    public FleetRejectedReport? GetLatestRejected(string robotCode) => null;
}
