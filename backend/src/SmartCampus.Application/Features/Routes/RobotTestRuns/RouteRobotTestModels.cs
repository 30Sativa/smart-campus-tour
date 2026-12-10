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
    DateTimeOffset? StartedAt,
    DateTimeOffset? FinishedAt);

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
    DateTimeOffset? FinishedAt,
    Guid? PassedRouteTestRunId,
    IReadOnlyList<RouteRobotTestLegView> Legs);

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
    public static RouteRobotTestRunView ToView(RouteRobotTestRun run, IReadOnlyList<RouteRevisionStop> stops, Robot? robot = null,
        string? startedByName = null)
    {
        var names = Names(stops);
        // A navigation that was not loaded is null at run time even though the scaffold declares it non-nullable.
        Robot? loadedRobot = run.Robot;
        User? starter = run.StartedByUser;
        var shown = robot ?? loadedRobot;
        var legs = run.RouteRobotTestLegs.OrderBy(leg => leg.LegIndex).Select(leg => new RouteRobotTestLegView(
            leg.LegIndex, leg.FromNode, leg.ToNode, RouteLegNodes.Name(leg.FromNode, names), RouteLegNodes.Name(leg.ToNode, names),
            leg.LegIndex == 0, leg.Status, leg.DistanceErrorM, leg.StartedAt, leg.FinishedAt)).ToArray();
        return new RouteRobotTestRunView(run.Id, run.RouteRevisionId, run.MapVersionId, run.RobotId, shown?.RobotCode ?? "",
            shown?.DisplayName, run.StartedByUserId, startedByName ?? starter?.FullName, run.StartedAt, run.Status, run.CurrentLegIndex,
            legs.Length, run.FailureCode, run.FailureMessage, run.FinishedAt, run.RouteTestRunId, legs);
    }

    public static IReadOnlyList<RouteRevisionStopName> Names(IReadOnlyList<RouteRevisionStop> stops) =>
        stops.Select(stop => new RouteRevisionStopName(stop.PoiProposalRevisionId, stop.Name)).ToArray();
}
