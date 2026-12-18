using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRobotTestLegView(
    int LegIndex,
    string FromNode,
    string ToNode,
    string FromName,
    string ToName,
    bool IsApproach,
    string Status,
    double? DistanceErrorM,
    string? FailureCode,
    DateTimeOffset? StartedAt,
    DateTimeOffset? FinishedAt);

/// <summary>
/// A point the run reached off target or not at all, the run went on (18/12/2026 rule, ADR-0098). <c>Reason</c> is the leg's
/// <c>FailureCode</c>: DEVIATED or the robot's Nav2 code. <c>ProposalId</c> links the POI when the list endpoint knows it.
/// </summary>
public sealed record RouteRobotTestFailedStopView(
    int LegIndex,
    Guid? PoiRevisionId,
    Guid? ProposalId,
    string PoiName,
    string FromPoiName,
    string Reason,
    double? OffsetM);

public sealed record RouteRobotTestRunView(
    Guid Id,
    Guid RouteRevisionId,
    Guid MapVersionId,
    Guid RobotId,
    string RobotCode,
    string? RobotDisplayName,
    Guid StartedByUserId,
    string? StartedByName,
    DateTimeOffset StartedAt,
    string Status,
    int CurrentLegIndex,
    int LegCount,
    string? FailureCode,
    string? FailureMessage,
    string? AbortReason,
    DateTimeOffset? FinishedAt,
    Guid? PassedRouteTestRunId,
    IReadOnlyList<RouteRobotTestLegView> Legs,
    IReadOnlyList<RouteRobotTestFailedStopView> FailedStops);

/// <summary>A POI of the revision that is not "Đã kiểm" (ADR-0098), so the route cannot be tested yet.</summary>
public sealed record RouteUnverifiedPoiView(Guid? ProposalId, Guid PoiRevisionId, string Name);

public sealed record RouteRevisionRobotTestRunsView(
    Guid RouteRevisionId,
    bool CanStart,
    string? BlockerCode,
    string? BlockerMessage,
    IReadOnlyList<RouteUnverifiedPoiView> UnverifiedPois,
    Guid? ReadyRobotId,
    string? ReadyRobotCode,
    string? ReadyRobotDisplayName,
    string? MapAreaName,
    int? MapVersionNumber,
    IReadOnlyList<RouteRobotTestRunView> Runs);

public sealed record RouteLegEvidenceLegView(string FromNode, string ToNode, string FromName, string ToName, int TimesRun, int TimesWithin);

public sealed record RouteLegEvidenceView(Guid RouteRevisionId, IReadOnlyList<RouteLegEvidenceLegView> Legs);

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
