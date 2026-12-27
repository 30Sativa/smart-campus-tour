namespace SmartCampus.Application.Features.FleetSync;

public static class BridgeVersionStatuses
{
    /// <summary>At or above the minimum, or no minimum configured.</summary>
    public const string Current = "CURRENT";
    /// <summary>Its build is below FleetCommands:MinBridgeBuild: update the bridge on the robot.</summary>
    public const string Outdated = "OUTDATED";
    /// <summary>A commit without a build (a side branch, or another tag): it cannot be compared, only shown.</summary>
    public const string Unverifiable = "UNVERIFIABLE";
    /// <summary>The robot never reported one: a bridge from before ADR-0096, or one run from a source checkout.</summary>
    public const string Unreported = "UNREPORTED";
}
