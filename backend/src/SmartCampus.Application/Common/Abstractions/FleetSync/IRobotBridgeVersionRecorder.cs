namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>
/// ADR-0096: keeps dbo.Robots.BridgeCommit/BridgeBuild/BridgeSeenAt at what the robot last reported. Writes only when the
/// pair changes, so steady telemetry never bumps Robot.RowVersion.
/// </summary>
public interface IRobotBridgeVersionRecorder
{
    Task RecordAsync(string robotCode, string commit, int? build, DateTimeOffset seenAt, CancellationToken cancellationToken);
}
