using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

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
