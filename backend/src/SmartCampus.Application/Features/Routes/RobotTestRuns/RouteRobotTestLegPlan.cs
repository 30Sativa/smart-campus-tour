using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>One leg the robot drives in a route test run, before it is stored (ADR-0098).</summary>
public sealed record RouteRobotTestLegTarget(int LegIndex, string FromNode, string ToNode, decimal X, decimal Y, decimal Yaw)
{
    /// <summary>Leg 0 brings the robot from wherever it stands to S; it is not a route leg but must still arrive.</summary>
    public bool IsApproach => LegIndex == 0;
}

/// <summary>
/// ADR-0098: the legs of a route test run. The robot first drives to S (the revision's start pose), then every stop in the
/// default order (StopOrder) and back to S: [CURRENT → S], S → p1, p1 → p2, …, pn → S. It returns to S whatever the end
/// mode: a LAST_POI route still ends its test at S, and a POSE route's end pose is S (ROUTE_END_POSE_NOT_START).
/// A stop's target is its saved pose, the exact POI revision pose the route pins.
/// </summary>
public static class RouteRobotTestLegPlan
{
    public static IReadOnlyList<RouteRobotTestLegTarget> For(RouteRevision revision, IReadOnlyList<RouteRevisionStop> stops)
    {
        var ordered = stops.OrderBy(stop => stop.StopOrder).ToArray();
        var legs = new List<RouteRobotTestLegTarget>(ordered.Length + 2)
        {
            new(0, RouteLegNodes.Current, RouteLegNodes.Start, revision.StartX, revision.StartY, revision.StartYaw)
        };
        var from = RouteLegNodes.Start;
        foreach (var stop in ordered)
        {
            var to = RouteLegNodes.Poi(stop.PoiProposalRevisionId);
            legs.Add(new(legs.Count, from, to, stop.X, stop.Y, stop.Yaw));
            from = to;
        }
        legs.Add(new(legs.Count, from, RouteLegNodes.Start, revision.StartX, revision.StartY, revision.StartYaw));
        return legs;
    }

    /// <summary>The route legs only, without the approach: S → p1 … pn → S, the legs the evidence counts.</summary>
    public static IReadOnlyList<RouteRobotTestLegTarget> RouteLegs(RouteRevision revision, IReadOnlyList<RouteRevisionStop> stops) =>
        For(revision, stops).Where(leg => !leg.IsApproach).ToArray();
}
