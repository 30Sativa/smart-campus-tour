namespace SmartCampus.Application.Features.Routes;

/// <summary>ADR-0102: what deleting a route removed: its revisions, manual test records and robot test runs.</summary>
public sealed record RouteDeletionCounts(int Revisions, int TestRuns, int RobotTestRuns);
