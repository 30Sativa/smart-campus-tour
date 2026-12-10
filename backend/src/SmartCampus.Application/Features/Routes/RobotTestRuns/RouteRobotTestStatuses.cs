namespace SmartCampus.Application.Features.Routes;

/// <summary>Stored values of <c>RouteRobotTestRuns.Status</c> (ADR-0098).</summary>
public static class RouteRobotTestRunStatuses
{
    public const string Queued = "Queued";
    public const string Running = "Running";
    public const string Passed = "Passed";
    public const string Failed = "Failed";
    public const string Cancelled = "Cancelled";
    public const string TimedOut = "TimedOut";

    public static bool IsOpen(string status) => status is Queued or Running;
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
