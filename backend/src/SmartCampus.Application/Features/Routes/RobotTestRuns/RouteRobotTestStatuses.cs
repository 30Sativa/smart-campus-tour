namespace SmartCampus.Application.Features.Routes;

/// <summary>Stored values of <c>RouteRobotTestRuns.Status</c> (ADR-0098).</summary>
public static class RouteRobotTestRunStatuses
{
    public const string Queued = "Queued";
    public const string Running = "Running";
    public const string Passed = "Passed";
    public const string Failed = "Failed";
    /// <summary>Stopped by a heavy failure (18/12/2026 update): see <c>RouteRobotTestRuns.AbortReason</c>.</summary>
    public const string Aborted = "Aborted";
    /// <summary>Before v1.41 a stop by Technical Staff; kept for older rows, new runs end <see cref="Aborted"/> CANCELLED.</summary>
    public const string Cancelled = "Cancelled";
    /// <summary>Before v1.41 a timed-out leg; kept for older rows, new runs end <see cref="Aborted"/> TIMEOUT.</summary>
    public const string TimedOut = "TimedOut";

    public static bool IsOpen(string status) => status is Queued or Running;
}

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
        timeoutReason is Tours.RobotCommandTimeouts.StreamChanged or RouteRobotTestProgress.DisconnectedCode ? Disconnected : Timeout;
}

/// <summary>Stored values of <c>RouteRobotTestLegs.Status</c> (ADR-0098).</summary>
public static class RouteRobotTestLegStatuses
{
    public const string Pending = "Pending";
    public const string Running = "Running";
    public const string Arrived = "Arrived";
    public const string Deviated = "Deviated";
    public const string Failed = "Failed";

    public static bool IsOpen(string status) => status is Pending or Running;
}

/// <summary>
/// ADR-0098 node encoding of <c>FromNode</c>/<c>ToNode</c>: <see cref="Start"/> is the revision's start pose, <see cref="Current"/>
/// wherever the robot is (only the approach leg starts there), otherwise the POI revision id formatted "D".
/// </summary>
public static class RouteLegNodes
{
    public const string Start = "S";
    public const string Current = "CURRENT";
    public const string CurrentName = "Vị trí hiện tại của robot";

    public static string Poi(Guid poiRevisionId) => poiRevisionId.ToString("D");

    /// <summary>The name a screen shows: the start, the robot's position, or the stop's POI name from the revision.</summary>
    public static string Name(string node, IReadOnlyList<RouteRevisionStopName> stops) => node switch
    {
        Start => RouteVerification.StartName,
        Current => CurrentName,
        _ => stops.FirstOrDefault(stop => string.Equals(Poi(stop.PoiRevisionId), node, StringComparison.OrdinalIgnoreCase))?.Name ?? node
    };
}

/// <summary>A stop's POI revision and name, enough to name a leg node.</summary>
public sealed record RouteRevisionStopName(Guid PoiRevisionId, string Name);

/// <summary>ADR-0098: <c>RouteTestRuns.VerificationMethod</c>; NULL is an old manual record.</summary>
public static class RouteVerificationMethods
{
    public const string RobotRun = "ROBOT_RUN";
}

/// <summary>One leg of a revision with how often robots drove it on the same map version (ADR-0098).</summary>
public sealed record RobotLegEvidenceCount(string FromNode, string ToNode, int TimesRun, int TimesWithin);
