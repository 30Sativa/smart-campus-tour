namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public interface IFleetRobotHostTracker
{
    public const string HostChangedAuditAction = "ROBOT_HOST_CHANGED";
    public const string SourceFleetSync = "FLEET_SYNC";
    public const string SourceDiagnostics = "DIAGNOSTICS";

    Task RecordHostSeenAsync(
        string robotCode,
        string? rawHostId,
        string? rawHostname,
        DateTimeOffset seenAt,
        string source,
        CancellationToken cancellationToken);
}
