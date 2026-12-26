using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Preparation;

/// <summary>Resolves what a new Tour runs on and reserves (ADR-0034, ADR-0035).</summary>
internal static class TourTarget
{
    public static async Task<(RouteRevision Revision, RouteTestRunView Run)> RequireTestedRevisionAsync(
        IRouteRevisionRepository revisions, IMapVersionRepository maps, Guid revisionId, bool lockTarget, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(revisionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản tuyến.");
        // Create holds the Route lock through commit, so a deactivation cannot slip between this check and the new Tour.
        var route = await (lockTarget ? revisions.LockRouteAsync(revision.RouteId, ct) : revisions.FindRouteAsync(revision.RouteId, ct));
        if (route is not { IsOpenForNewTours: true })
            throw new ConflictException("Tuyến đã ngừng sử dụng nên không dùng được cho Tour mới.", "ROUTE_UNAVAILABLE");
        if (lockTarget) await EnsureNoRetiredPoiAsync(revisions, revision.Id, ct);
        var run = await RequireSchedulableRevisionAsync(revisions, maps, revision, lockTarget, ct);
        // Only new Tours: READY repeats the schedulable check, and retiring is refused while SCHEDULED or READY Tours use the
        // version (ADR-0041). Create holds the map lock taken above, so a retirement cannot slip in before commit.
        await MapRetirement.EnsureActiveAsync(maps, revision.MapVersionId, ct);
        return (revision, run);
    }

    public const string RouteHasRetiredPoiCode = "ROUTE_HAS_RETIRED_POI";
    public const string RouteNarrationNotApprovedCode = "ROUTE_NARRATION_NOT_APPROVED";

    /// <summary>
    /// ADR-0062: a new Tour (regular or quick) never starts on a route revision with a retired or discarded POI, or with
    /// a stop that has no approved narration (saved before ADR-0060). The
    /// stop POIs are row-locked as retire and discard lock them, after the Route lock and before the map lock (the order
    /// SaveRouteRevision uses), and read again under that lock. READY and Start do not ask: a Tour already created keeps
    /// its route, and its page warns instead.
    /// </summary>
    private static async Task EnsureNoRetiredPoiAsync(IRouteRevisionRepository revisions, Guid revisionId, CancellationToken ct)
    {
        var stops = await revisions.GetStopsAsync(revisionId, ct);
        var pois = await revisions.FindPoiRevisionsAsync(stops.Select(stop => stop.PoiProposalRevisionId).Distinct().ToArray(), ct);
        var proposalByRevision = pois.ToDictionary(poi => poi.Id, poi => poi.ProposalId);
        var locked = await revisions.LockPoiProposalsAsync(proposalByRevision.Values.Distinct().ToArray(), ct);
        var names = stops.OrderBy(stop => stop.StopOrder)
            .Where(stop => proposalByRevision.TryGetValue(stop.PoiProposalRevisionId, out var id) && locked.TryGetValue(id, out var proposal) &&
                           (proposal.RetiredAt is not null || proposal.DiscardedAt is not null))
            .Select(stop => stop.Name).Distinct().ToArray();
        if (names.Length > 0)
            throw new ConflictException(
                $"Tuyến có POI đã ngưng dùng: {string.Join(", ", names)}. Lưu phiên bản tuyến mới không có POI này, hoặc dùng lại POI.",
                RouteHasRetiredPoiCode);
        // A stop saved before ADR-0060 carries narration nobody approved; saving the route again pins approved narration.
        if (stops.Any(stop => stop.NarrationRevisionId is null))
            throw new ConflictException("Tuyến này được lưu trước khi có bước duyệt thuyết minh. Lưu lại tuyến để dùng thuyết minh đã duyệt.",
                RouteNarrationNotApprovedCode);
    }

    /// <summary>
    /// The part of the create check that READY repeats (ADR-0034). Route availability is left out: a deactivated
    /// route keeps the Tours already scheduled on it (ADR-0037).
    /// </summary>
    public static async Task<RouteTestRunView> RequireSchedulableRevisionAsync(IRouteRevisionRepository revisions,
        IMapVersionRepository maps, RouteRevision revision, bool lockTarget, CancellationToken ct)
    {
        if (await revisions.GetSubmissionsAsync(revision.Id, ct) is not { Count: > 0 })
            throw new ConflictException("Phiên bản tuyến chưa được gửi kiểm chứng.", "ROUTE_NOT_SUBMITTED");
        var view = await RouteRevisionMapper.Load(revisions, revision.RouteId, revision.Id, false, ct);
        // ADR-0102: a revision returned to Staff takes no Tour, whatever its runs say.
        if (view.VerificationStatus == RouteRevisionReturns.Returned)
            throw new ConflictException(RouteRevisionReturns.ReturnedMessage, RouteRevisionReturns.ReturnedCode);
        var run = view.VerificationStatus == "PASS" ? view.TestRuns.SingleOrDefault(item => item.Id == view.EffectiveTestRunId) : null;
        if (run is null)
            throw new ConflictException(RouteTestPassRequiredMessage(view), "ROUTE_TEST_PASS_REQUIRED");
        if (view.EligibilityIssues.Count > 0)
            throw new ConflictException("Có POI trong tuyến không còn kết quả đạt.", "POI_VERIFICATION_STALE");
        var map = await maps.FindMapVersionAsync(revision.MapVersionId, includePackage: false, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản bản đồ.");
        if (lockTarget) await maps.LockMapPreparationStateAsync(map.Id, ct);
        (await MapPreparationEligibility.LoadAsync(maps, map, ct)).EnsureCanUse();
        return run;
    }

    /// <summary>
    /// Why the revision has no applied PASS. A FAIL may have been recorded on another save with the same path (ADR-0023
    /// addendum), so the message names the run itself rather than "this revision".
    /// </summary>
    internal static string RouteTestPassRequiredMessage(RouteRevisionView view)
    {
        // ADR-0065: a voting route whose PASS runs have not yet driven every leg a vote could pick.
        if (view.VerificationStatus == RouteLegCoverage.LegsIncomplete && view.LegCoverage is { } coverage)
            return "Tuyến cho Viewer chọn điểm tiếp theo chưa có lần chạy thử đạt đi đủ mọi điểm dừng theo một thứ tự. Ghi một lần chạy thử đạt.";
        if (view.VerificationStatus != "FAIL" || view.TestRuns.SingleOrDefault(item => item.Id == view.EffectiveTestRunId) is not { } failed)
            return "Phiên bản tuyến chưa có kết quả chạy thử đạt.";
        var at = failed.CheckedAt.ToOffset(TimeSpan.FromHours(7)).ToString("dd/MM HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        return string.IsNullOrWhiteSpace(failed.FailureReason)
            ? $"Lần chạy thử mới nhất của đường đi này không đạt ({at})."
            : $"Lần chạy thử mới nhất của đường đi này không đạt ({at}: lý do {failed.FailureReason}).";
    }

    /// <summary>
    /// Null when this robot can run the revision: the shared readiness rule (ADR-0066). Create, slots, the robot list, READY
    /// and Start all ask here.
    /// </summary>
    public static string? RobotBlockReason(Robot robot, MapDeploymentCheck? latestDeployment, MapVersion map, RouteRevision revision) =>
        RobotMapReadiness.EvaluateForRoute(robot, latestDeployment, map, revision).Message;

    /// <summary>The physical robot a reservation holds; null when it cannot be found.</summary>
    public static async Task<Robot?> FindReservedRobotAsync(IRouteRevisionRepository revisions, Guid robotId, CancellationToken ct) =>
        await revisions.GetRobotCodeAsync(robotId, ct) is { } robotCode ? await revisions.FindPhysicalRobotAsync(robotCode, ct) : null;

    /// <summary>Null when the reserved robot can run the revision. READY and the Start preflight both ask here.</summary>
    public static async Task<string?> ReservedRobotIssueAsync(IRouteRevisionRepository revisions, Robot? robot, RouteRevision revision,
        CancellationToken ct) =>
        robot is not null && await revisions.GetMapAsync(revision.MapVersionId, ct) is { } map
            ? RobotBlockReason(robot, await revisions.GetLatestDeploymentForRobotAsync(robot.Id, ct), map, revision)
            : "Không xác định được robot hoặc bản đồ của Tour.";

    public static async Task RequireUsableRobotAsync(IRouteRevisionRepository revisions, Robot robot, RouteRevision revision, CancellationToken ct)
    {
        var map = await revisions.GetMapAsync(revision.MapVersionId, ct) ?? throw new NotFoundException("Không tìm thấy phiên bản bản đồ.");
        var deployment = await revisions.GetLatestDeploymentForRobotAsync(robot.Id, ct);
        if (RobotBlockReason(robot, deployment, map, revision) is { } reason)
            throw new ConflictException(reason, "ROBOT_NOT_READY_FOR_ROUTE");
    }

    /// <summary>
    /// The reservation length, estimated from the revision's own dwell and stop positions; the test run only proves the
    /// route can be driven, it no longer sizes the hold.
    /// </summary>
    public static async Task<TourReservationPlan> PlanReservationAsync(IRouteRevisionRepository revisions, RouteRevision revision,
        TourScheduleSettings settings, CancellationToken ct)
    {
        var estimate = TourSchedule.EstimatedDurationSeconds(revision, await revisions.GetStopsAsync(revision.Id, ct),
            settings.EstimatedSpeedMetersPerSecond);
        return new(TourSchedule.StoredDurationSeconds(estimate), estimate);
    }

    public static async Task RequireOperatorAsync(IRouteRevisionRepository revisions, Guid userId, CancellationToken ct)
    {
        var user = await revisions.FindUserAsync(userId, ct);
        if (user is null || !user.IsActive || !ApplicationRoles.TryResolve(user.UserRoles.Select(role => role.Role), out var role) ||
            role != ApplicationRoles.Staff)
            throw new ConflictException("Người vận hành phải là tài khoản Staff đang hoạt động.", "OPERATOR_REQUIRED");
    }
}
