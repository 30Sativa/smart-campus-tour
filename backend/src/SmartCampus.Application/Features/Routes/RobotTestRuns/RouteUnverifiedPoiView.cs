namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>A POI of the revision that is not "Đã kiểm" (ADR-0098), so the route cannot be tested yet.</summary>
public sealed record RouteUnverifiedPoiView(Guid? ProposalId, Guid PoiRevisionId, string Name);
