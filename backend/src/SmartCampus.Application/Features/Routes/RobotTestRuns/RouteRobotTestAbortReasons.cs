using SmartCampus.Application.Features.FleetCommands;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>
/// Stored values of <c>RouteRobotTestRuns.AbortReason</c> (ADR-0098, 18/12/2026 update): the heavy failures that stop a run
/// at once. A light failure (a deviated arrival, or Nav2 could not reach the target and the robot stands still) fails only
/// its leg and the robot drives the next one from where it stands.
/// </summary>
public static class RouteRobotTestAbortReasons
{
    public const string Timeout = "TIMEOUT";
    public const string Disconnected = "DISCONNECTED";
    public const string Cancelled = "CANCELLED";
    public const string EStop = "ESTOP";

    /// <summary>The robot's FAILED/REJECTED reason when it is a heavy one, otherwise null (a light Nav2 failure).</summary>
    public static string? FromRobotReason(string? reasonCode)
    {
        if (string.IsNullOrEmpty(reasonCode)) return null;
        var code = reasonCode.ToUpperInvariant();
        if (code.Contains("ESTOP") || code.Contains("E_STOP") || code.Contains("EMERGENCY") || code.Contains("SAFETY"))
            return EStop;
        // fleet_bridge interrupts its own goal when the link to the server drops (LOCAL_LINK_LOSS).
        if (code.Contains("LINK_LOSS")) return Disconnected;
        return null;
    }

    /// <summary>A command timeout's reason: a new Fleet Sync stream or a silent robot is a lost connection, the rest a timeout.</summary>
    public static string FromTimeout(string timeoutReason) =>
        timeoutReason is RobotCommandTimeouts.StreamChanged or RouteRobotTestProgress.DisconnectedCode ? Disconnected : Timeout;
}
