namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public interface IFleetTelemetryStore
{
    Task<FleetTelemetryApplyResult> ApplyAsync(
        FleetTelemetrySnapshot snapshot,
        CancellationToken cancellationToken);

    IReadOnlyList<FleetTelemetrySnapshot> GetLatest();

    /// <summary>Remembers, in memory only, the robot's newest report refused with MAP_CONTEXT_MISMATCH.</summary>
    void RecordRejected(string robotCode, FleetRejectedReport report);

    FleetRejectedReport? GetLatestRejected(string robotCode);
}
