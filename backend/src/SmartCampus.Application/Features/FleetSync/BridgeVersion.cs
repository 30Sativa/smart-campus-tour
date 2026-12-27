using System.Text.RegularExpressions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetSync;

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
