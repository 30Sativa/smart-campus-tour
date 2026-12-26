namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

public sealed record RouteLegEvidenceView(Guid RouteRevisionId, IReadOnlyList<RouteLegEvidenceLegView> Legs);
