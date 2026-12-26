namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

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
