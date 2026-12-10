using System.Text.RegularExpressions;
using SmartCampus.Domain.Entities;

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

/// <summary>The robot page's "Bridge &lt;commit&gt;" (ADR-0096).</summary>
public sealed record BridgeVersionView(string? Commit, int? Build, DateTimeOffset? SeenAt, string Status, string? RequiredCommit, int? RequiredBuild);

public static partial class BridgeVersion
{
    public static string? NormalizeCommit(string? commit)
    {
        var trimmed = commit?.Trim().ToLowerInvariant();
        return trimmed is not null && Sha().IsMatch(trimmed) ? trimmed : null;
    }

    public static BridgeVersionView View(Robot robot, BridgeVersionSettings settings)
    {
        var status = robot.BridgeCommit is null ? BridgeVersionStatuses.Unreported
            : settings.MinBridgeBuild is not { } minimum ? BridgeVersionStatuses.Current
            : robot.BridgeBuild is not { } build ? BridgeVersionStatuses.Unverifiable
            : build < minimum ? BridgeVersionStatuses.Outdated
            : BridgeVersionStatuses.Current;
        return new(robot.BridgeCommit, robot.BridgeBuild, robot.BridgeSeenAt, status, settings.MinBridgeCommit, settings.MinBridgeBuild);
    }

    [GeneratedRegex("^[0-9a-f]{7,40}$")]
    private static partial Regex Sha();
}
