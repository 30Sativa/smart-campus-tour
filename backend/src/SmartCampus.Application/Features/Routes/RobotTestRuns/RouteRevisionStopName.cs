namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>A stop's POI revision and name, enough to name a leg node.</summary>
public sealed record RouteRevisionStopName(Guid PoiRevisionId, string Name);
