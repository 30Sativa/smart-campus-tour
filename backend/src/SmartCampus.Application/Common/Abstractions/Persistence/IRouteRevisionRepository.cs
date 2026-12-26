using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IRouteRevisionRepository
{
    Task LockRequestAsync(Guid actorUserId, Guid requestId, string operation, CancellationToken ct);
    Task<RouteRevision?> FindRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct);
    Task<Route?> LockRouteAsync(Guid routeId, CancellationToken ct);
    Task<Route?> FindRouteAsync(Guid routeId, CancellationToken ct);
    Task<RouteRevision?> FindRevisionAsync(Guid revisionId, CancellationToken ct);
    Task<RouteRevision?> FindRevisionRequestAsync(Guid routeId, Guid actorUserId, Guid requestId, CancellationToken ct);
    Task<RouteRevision?> GetCurrentRevisionAsync(Guid routeId, CancellationToken ct);
    Task<IReadOnlyList<RouteRevision>> GetRevisionsAsync(Guid routeId, bool submittedOnly, CancellationToken ct);
    Task<MapVersion?> GetMapAsync(Guid mapVersionId, CancellationToken ct);
    Task<IReadOnlyList<RoutePoiRevisionEvidence>> GetPoiEvidenceAsync(IReadOnlyCollection<Guid> revisionIds, CancellationToken ct);
    Task<PoiVerificationRecord?> GetEffectivePoiVerificationAsync(Guid proposalId, byte[] fingerprint, CancellationToken ct);
    /// <summary>The current APPROVED narration of each of these POI proposals that has one (ADR-0060).</summary>
    Task<IReadOnlyList<PoiNarrationRevision>> GetApprovedNarrationsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken ct);
    /// <summary>Untracked revisions with these ids; unknown ids are left out.</summary>
    Task<IReadOnlyList<PoiProposalRevision>> FindPoiRevisionsAsync(IReadOnlyCollection<Guid> revisionIds, CancellationToken ct);
    /// <summary>
    /// UPDLOCK/HOLDLOCK row locks on these POI proposals, taken one at a time in Guid order like the pose import, so a
    /// concurrent discard or retire of one of them serializes with the route save (ADR-0062).
    /// </summary>
    Task<IReadOnlyDictionary<Guid, PoiProposal>> LockPoiProposalsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken ct);
    /// <summary>Untracked proposals with these ids, discarded or retired ones included.</summary>
    Task<IReadOnlyList<PoiProposal>> FindPoiProposalsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken ct);
    /// <summary>The current revision (PoiProposals.CurrentRevision) of each of these proposals, untracked (ADR-0098).</summary>
    Task<IReadOnlyList<PoiProposalRevision>> FindCurrentPoiRevisionsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken ct);
    /// <summary>The newest ROUTE_DEACTIVATED audit of this route with its actor's name, if any.</summary>
    Task<ActorStamp?> FindLastRouteDeactivationAsync(Guid routeId, CancellationToken ct);
    Task<PoiProposalRevision?> FindPoiRevisionAsync(Guid revisionId, CancellationToken ct);
    Task<PoiVerificationRecord?> FindPoiVerificationAsync(Guid verificationId, CancellationToken ct);
    Task<IReadOnlyList<RouteRevisionStop>> GetStopsAsync(Guid revisionId, CancellationToken ct);
    Task<IReadOnlyList<RouteRevisionSubmission>> GetSubmissionsAsync(Guid revisionId, CancellationToken ct);
    Task<IReadOnlyList<RouteTestRun>> GetTestRunsAsync(Guid revisionId, CancellationToken ct);
    Task<IReadOnlyList<RouteTestRun>> GetTestRunsForRouteAsync(Guid routeId, CancellationToken ct);
    Task<PagedResult<Guid>> ListCurrentRevisionIdsAsync(string? search, Guid? mapVersionId,
        string sort, int page, int size, CancellationToken ct, bool? isActive = null);
    /// <summary>Tours not started yet that name this route; they keep it after a deactivation.</summary>
    Task<IReadOnlyList<RouteScheduledTourView>> ListScheduledToursAsync(Guid routeId, CancellationToken ct);
    Task<AuditLog?> FindAvailabilityRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct);
    Task<RouteRevisionSubmission?> FindSubmissionRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct);
    Task<RouteTestRun?> FindTestRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct);
    Task<User?> FindUserAsync(Guid userId, CancellationToken ct);
    Task<IReadOnlyList<User>> ListActiveStaffUsersAsync(CancellationToken ct);
    Task<Robot?> FindPhysicalRobotAsync(string robotCode, CancellationToken ct);
    Task LockRobotDeploymentStateAsync(Guid robotId, CancellationToken ct);
    Task<MapDeploymentCheck?> GetLatestDeploymentForRobotAsync(Guid robotId, CancellationToken ct);
    Task<MapDeploymentCheck?> FindDeploymentAsync(Guid id, CancellationToken ct);
    Task<IReadOnlyList<RouteRevision>> ListSubmittedPendingAsync(CancellationToken ct);
    Task<string?> GetRobotCodeAsync(Guid robotId, CancellationToken ct);
    /// <summary>ADR-0102: the returns of the route's revisions, with who returned each; at most one per revision.</summary>
    Task<IReadOnlyList<RouteRevisionReturn>> ListReturnsAsync(Guid routeId, CancellationToken ct);
    /// <summary>
    /// ADR-0102: the names of every Tour, in any state, on the route or on one of its revisions, newest scheduled first.
    /// Empty means the route can be deleted.
    /// </summary>
    Task<IReadOnlyList<string>> ListRouteTourNamesAsync(Guid routeId, CancellationToken ct);
    /// <summary>ADR-0102: what a delete of the route removes, counted before it.</summary>
    Task<RouteDeletionCounts> CountRouteDeletionAsync(Guid routeId, CancellationToken ct);
    /// <summary>
    /// ADR-0102: deletes the route and everything under it in the caller's transaction (dbo.DeleteVersionedRoute, which
    /// refuses with ROUTE_HAS_TOURS if a Tour appeared since the caller checked).
    /// </summary>
    Task DeleteRouteAsync(Guid routeId, CancellationToken ct);
    void Add(Route route);
    void Add(RouteRevision revision);
    void Add(RouteRevisionStop stop);
    void Add(RouteRevisionSubmission submission);
    void Add(RouteTestRun run);
    void Add(RouteRevisionReturn returned);
    void AddAudit(AuditLog audit);
}
