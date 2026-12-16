namespace SmartCampus.Application.Features.MapPoi;

/// <summary>ADR-0102: a route that stops at a POI, named by its newest revision.</summary>
public sealed record PoiRouteUse(Guid ProposalId, Guid RouteId, string RouteName);

/// <summary>ADR-0102: what deleting a POI removed: its revisions and its robot check runs.</summary>
public sealed record PoiDeletionCounts(int Revisions, int CheckRuns);

public sealed record DeletePoiProposalResult(Guid ProposalId, string Name, int DeletedRevisions, int DeletedCheckRuns);
