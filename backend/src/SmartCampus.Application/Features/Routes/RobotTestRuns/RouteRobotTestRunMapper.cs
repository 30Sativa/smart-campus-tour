using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

public static class RouteRobotTestRunMapper
{
    /// <param name="robot">The run's robot when its navigation is not loaded (a run just created).</param>
    /// <param name="startedByName">The starter's name when <see cref="RouteRobotTestRun.StartedByUser"/> is not loaded.</param>
    /// <param name="proposalByPoiRevision">POI revision id to POI proposal id, for the failed points' links; optional.</param>
    public static RouteRobotTestRunView ToView(RouteRobotTestRun run, IReadOnlyList<RouteRevisionStop> stops, Robot? robot = null,
        string? startedByName = null, IReadOnlyDictionary<Guid, Guid>? proposalByPoiRevision = null)
    {
        var names = Names(stops);
        return ToView(run, names, robot, startedByName, proposalByPoiRevision);
    }

    public static RouteRobotTestRunView ToView(RouteRobotTestRun run, IReadOnlyList<RouteRevisionStopName> names, Robot? robot = null,
        string? startedByName = null, IReadOnlyDictionary<Guid, Guid>? proposalByPoiRevision = null)
    {
        // A navigation that was not loaded is null at run time even though the scaffold declares it non-nullable.
        Robot? loadedRobot = run.Robot;
        User? starter = run.StartedByUser;
        var shown = robot ?? loadedRobot;
        var legs = run.RouteRobotTestLegs.OrderBy(leg => leg.LegIndex).Select(leg => new RouteRobotTestLegView(
            leg.LegIndex, leg.FromNode, leg.ToNode, RouteLegNodes.Name(leg.FromNode, names), RouteLegNodes.Name(leg.ToNode, names),
            leg.LegIndex == 0, leg.Status, leg.DistanceErrorM, leg.FailureCode, leg.StartedAt, leg.FinishedAt)).ToArray();
        return new RouteRobotTestRunView(run.Id, run.RouteRevisionId, run.MapVersionId, run.RobotId, shown?.RobotCode ?? "",
            shown?.DisplayName, run.StartedByUserId, startedByName ?? starter?.FullName, run.StartedAt, run.Status, run.CurrentLegIndex,
            legs.Length, run.FailureCode, run.FailureMessage, run.AbortReason, run.FinishedAt, run.RouteTestRunId, legs,
            FailedStops(run, legs, proposalByPoiRevision));
    }

    /// <summary>
    /// The light errors of the run: Deviated legs and Failed legs the run drove on from. The leg a heavy error stopped the run
    /// on (an Aborted run's current leg) is the stop reason, not a failed point.
    /// </summary>
    public static IReadOnlyList<RouteRobotTestFailedStopView> FailedStops(RouteRobotTestRun run, IReadOnlyList<RouteRobotTestLegView> legs,
        IReadOnlyDictionary<Guid, Guid>? proposalByPoiRevision = null) => legs
        .Where(leg => leg.Status is RouteRobotTestLegStatuses.Deviated ||
                      (leg.Status == RouteRobotTestLegStatuses.Failed &&
                       !(run.Status == RouteRobotTestRunStatuses.Aborted && leg.LegIndex == run.CurrentLegIndex)))
        .Select(leg =>
        {
            Guid? poiRevisionId = Guid.TryParse(leg.ToNode, out var id) ? id : null;
            Guid? proposalId = poiRevisionId is { } revisionId && proposalByPoiRevision is not null &&
                               proposalByPoiRevision.TryGetValue(revisionId, out var proposal) ? proposal : null;
            return new RouteRobotTestFailedStopView(leg.LegIndex, poiRevisionId, proposalId, leg.ToName, leg.FromName,
                leg.FailureCode ?? (leg.Status == RouteRobotTestLegStatuses.Deviated ? "DEVIATED" : "NAVIGATION_FAILED"), leg.DistanceErrorM);
        }).ToArray();

    public static IReadOnlyList<RouteRevisionStopName> Names(IReadOnlyList<RouteRevisionStop> stops) =>
        stops.Select(stop => new RouteRevisionStopName(stop.PoiProposalRevisionId, stop.Name)).ToArray();
}
