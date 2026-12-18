using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRevisionView(Guid RouteId, Guid RevisionId, int RevisionNumber, string Name,
    string? Description, Guid MapVersionId, string MapKey, string MapPackageSha256,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode, decimal? EndX, decimal? EndY,
    decimal? EndYaw, string ConfigurationFingerprint, bool IsSubmitted, string VerificationStatus,
    Guid? EffectiveTestRunId, string DurationStatus, int DwellDurationSeconds,
    IReadOnlyList<RouteRevisionStopView> Stops, IReadOnlyList<RouteTestRunView> TestRuns,
    IReadOnlyList<RouteRevisionSummaryView> RevisionHistory, IReadOnlyList<string> EligibilityIssues,
    bool IsActive = true, string RowVersion = "",
    // docs/lich-tour-theo-ca.md §4: kept apart from EligibilityIssues, which READY reads as stale POI evidence.
    string ScheduleFit = "UNKNOWN", int? ExpectedDurationSeconds = null,
    // ADR-0062: names of the stops whose POI is retired or discarded now. A new Tour is refused on such a revision.
    IReadOnlyList<string>? RetiredPoiNames = null,
    // ADR-0023 addendum: the other submitted saves the applied result also covers, and the Tours still to run on this save.
    IReadOnlyList<RouteSharedResultRevisionView>? SharedResultRevisions = null,
    IReadOnlyList<RouteScheduledTourView>? ScheduledTours = null,
    // ADR-0065: a voting route; VerificationStatus may then be LEGS_INCOMPLETE. LegCoverage is null on a fixed route.
    bool ViewerChoosesNextStop = false, RouteLegCoverageView? LegCoverage = null,
    // Only GET /api/routes fills it: whether any active robot is ready for this revision on its map, by the rule Tour
    // create applies (TourTarget.RobotBlockReason, ADR-0066). Null on every other view of a revision.
    bool? HasReadyRobot = null,
    // A stop saved before ADR-0060 has no approved narration (NarrationRevisionId NULL): no new Tour until resaved.
    bool NarrationNotApproved = false,
    // Who closed the route for new Tours, from the ROUTE_DEACTIVATED audit; null while open.
    ActorStamp? DeactivatedBy = null,
    // Area display name and map version number so Tour creation can name the blocked map without an extra map fetch.
    string? MapAreaName = null,
    int? MapVersionNumber = null,
    // ADR-0102: Technical Staff returned this revision to Staff (VerificationStatus RETURNED): why, when and who.
    string? ReturnReason = null,
    ActorStamp? ReturnedBy = null,
    // ADR-0102: the route can be deleted only while no Tour (any state) uses it; otherwise up to three Tour names and how
    // many more, and it can only be retired.
    bool CanDelete = false,
    IReadOnlyList<string>? DeleteBlockedBy = null,
    int DeleteBlockedMore = 0,
    // 18/12/2026: only GET of one revision fills it. The latest finished robot test run of this revision when it ended
    // Failed LEGS_FAILED: the points the robot did not reach right, so Staff can fix them. The POIs stay verified.
    RouteRobotRunFailureView? LatestRobotRunFailure = null);

public sealed record RouteRobotRunFailureView(Guid RunId, DateTimeOffset? FinishedAt, string RobotCode, string? RobotDisplayName,
    IReadOnlyList<RouteRobotTestFailedStopView> FailedPoints);
