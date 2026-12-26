namespace SmartCampus.Application.Features.FleetSync;

/// <summary>
/// ADR-0096: the oldest fleet_bridge runtime this server works with, from <c>FleetCommands:MinBridgeCommit</c> (the short
/// sha people talk about, shown on the robot page) and <c>FleetCommands:MinBridgeBuild</c> (its commit count since tag
/// robot-baseline-20261102, which is what is compared: the server has no git). Both null: no minimum, nothing is flagged.
/// </summary>
public sealed class BridgeVersionSettings
{
    public BridgeVersionSettings(string? minBridgeCommit = null, int? minBridgeBuild = null)
    {
        if (minBridgeBuild is < 0)
            throw new InvalidOperationException("FleetCommands:MinBridgeBuild must not be negative.");
        if (minBridgeCommit is not null && BridgeVersion.NormalizeCommit(minBridgeCommit) is null)
            throw new InvalidOperationException("FleetCommands:MinBridgeCommit must be 7 to 40 hex characters.");
        if (minBridgeCommit is not null && minBridgeBuild is null)
            throw new InvalidOperationException(
                "FleetCommands:MinBridgeCommit needs FleetCommands:MinBridgeBuild (git rev-list --count robot-baseline-20261102..<commit>).");
        MinBridgeCommit = minBridgeCommit is null ? null : BridgeVersion.NormalizeCommit(minBridgeCommit);
        MinBridgeBuild = minBridgeBuild;
    }

    public string? MinBridgeCommit { get; }
    public int? MinBridgeBuild { get; }
}
