using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>What starting a route test run on a revision needs, and why it cannot start (ADR-0098).</summary>
public sealed record RouteRobotTestPreconditionResult(
    RouteRevision Revision,
    IReadOnlyList<RouteRevisionStop> Stops,
    MapVersion Map,
    string MapAreaName,
    Robot? Robot,
    string? BlockerCode,
    string? BlockerMessage,
    IReadOnlyList<RouteUnverifiedPoiView> UnverifiedPois,
    IReadOnlyDictionary<Guid, Guid>? ProposalByPoiRevision = null)
{
    public bool CanStart => Robot is not null && BlockerCode is null;
}

/// <summary>
/// ADR-0098: the conditions of a route test run, in this order, shared by start (with the robot's update lock) and the
/// preview on the route page (without locks):
/// <list type="number">
/// <item>the revision was submitted (<see cref="NotSubmittedCode"/>);</item>
/// <item>it was not returned to Staff (<see cref="RouteRevisionReturns.ReturnedCode"/>, ADR-0102);</item>
/// <item>it is not already PASS (<see cref="AlreadyPassedCode"/>); a last result FAIL or none may run;</item>
/// <item>every POI it pins is "Đã kiểm" (<see cref="PoiNotVerifiedCode"/>, <see cref="RoutePoiStatus"/>);</item>
/// <item>one active robot is ready on the route's map by RobotMapReadiness.EvaluateForRoute, has loaded it, runs Nav2, is not
/// in or held for a Tour and is not busy (scanning, an open command, a POI check or a route test): the codes of
/// <see cref="RobotRunEligibility"/>, shared with the POI check.</item>
/// </list>
/// </summary>
public static class RouteRobotTestPreconditions
{
    public const string NotSubmittedCode = "ROUTE_NOT_SUBMITTED";
    public const string AlreadyPassedCode = "ROUTE_ALREADY_PASSED";
    public const string PoiNotVerifiedCode = "POI_NOT_VERIFIED";

    public static async Task<RouteRobotTestPreconditionResult> EvaluateAsync(IRouteRevisionRepository revisions, RobotRunSources robots,
        RouteRevision revision, FleetCommandSettings settings, double speedMetersPerSecond, DateTimeOffset now, bool lockRobot,
        CancellationToken ct)
    {
        var stops = await revisions.GetStopsAsync(revision.Id, ct);
        var map = await revisions.GetMapAsync(revision.MapVersionId, ct) ?? throw new NotFoundException("Map version", revision.MapVersionId);
        var area = map.AreaKeyNavigation?.DisplayName ?? map.AreaKey;
        var pois = await RoutePoiStatus.EvaluateAsync(revisions, stops, ct);
        var unverified = pois.UnverifiedStops.Select(stop => new RouteUnverifiedPoiView(
            pois.ProposalByStop.TryGetValue(stop.Id, out var proposalId) ? proposalId : null, stop.PoiProposalRevisionId, stop.Name)).ToArray();
        var proposalByPoiRevision = stops.Where(stop => pois.ProposalByStop.ContainsKey(stop.Id))
            .GroupBy(stop => stop.PoiProposalRevisionId)
            .ToDictionary(group => group.Key, group => pois.ProposalByStop[group.First().Id]);
        RouteRobotTestPreconditionResult Blocked(string code, string message) =>
            new(revision, stops, map, area, null, code, message, unverified, proposalByPoiRevision);

        if (await revisions.GetSubmissionsAsync(revision.Id, ct) is not { Count: > 0 })
            return Blocked(NotSubmittedCode, "Phiên bản tuyến chưa được gửi kiểm tra nên chưa chạy thử được.");
        // ADR-0102: a revision Technical Staff returned to Staff waits for a new revision; it is not run.
        if ((await revisions.ListReturnsAsync(revision.RouteId, ct)).Any(item => item.RouteRevisionId == revision.Id))
            return Blocked(RouteRevisionReturns.ReturnedCode, RouteRevisionReturns.ReturnedMessage);

        var routeRuns = await revisions.GetTestRunsForRouteAsync(revision.RouteId, ct);
        var path = RouteNavigationConfigurationFactory.FromRevision(revision, stops);
        var applied = RouteVerification.WithPoiChanges(
            RouteVerification.Evaluate(revision, stops, RouteVerification.RunsOnPath(routeRuns, path)), pois.AnyMoved);
        if (applied.Status == RouteLegCoverage.Pass)
            return Blocked(AlreadyPassedCode, "Phiên bản tuyến này đã chạy thử đạt, không cần chạy lại.");

        if (unverified.Length > 0)
            return Blocked(PoiNotVerifiedCode,
                $"Tuyến có POI chưa kiểm: {string.Join(", ", unverified.Select(poi => poi.Name))}. Kiểm các POI này bằng robot trước khi chạy thử tuyến.");

        // The robot's newest deployment check, read once per robot on this map; the readiness rule is Tour create's.
        var deployments = new Dictionary<Guid, MapDeploymentCheck?>();
        foreach (var robot in await robots.Robots.ListPhysicalRobotsWithNavStateAsync(ct))
            if (robot.AssignedMapVersionId == map.Id)
                deployments[robot.Id] = await revisions.GetLatestDeploymentForRobotAsync(robot.Id, ct);
        var window = TimeSpan.FromSeconds(Tours.TourSchedule.EstimatedDurationSeconds(revision, stops, speedMetersPerSecond)) +
            settings.AcceptWindow;
        var choice = await RobotRunEligibility.ChooseAsync(robots,
            robot => robot.AssignedMapVersionId == map.Id && robot.RobotMapLoad?.LoadedMapVersionId == map.Id &&
                     deployments.TryGetValue(robot.Id, out var deployment) &&
                     RobotMapReadiness.EvaluateForRoute(robot, deployment, map, revision).IsReady,
            area, map.VersionNumber, now, window, lockRobot, ct);
        if (choice.Robot is null)
            return Blocked(choice.Blocker?.Code ?? RobotRunEligibility.NoReadyRobotCode,
                choice.Blocker?.Message ?? RobotRunEligibility.NoReadyRobotMessage(area, map.VersionNumber));
        return new(revision, stops, map, area, choice.Robot, null, null, unverified, proposalByPoiRevision);
    }

    /// <summary>The 409 of a blocked start; POI_NOT_VERIFIED lists the POI names in <c>errors.blockers</c>.</summary>
    public static ConflictException ToConflict(RouteRobotTestPreconditionResult result) =>
        result.BlockerCode == PoiNotVerifiedCode
            ? new ConflictException(result.BlockerMessage!, PoiNotVerifiedCode,
                blockers: result.UnverifiedPois.Select(poi => new ConflictBlocker("POI", poi.Name)).ToArray())
            : new ConflictException(result.BlockerMessage ?? "Không chạy thử được tuyến này.", result.BlockerCode ?? "CONFLICT");
}
