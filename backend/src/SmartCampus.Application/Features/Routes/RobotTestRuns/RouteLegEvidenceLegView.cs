namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

public sealed record RouteLegEvidenceLegView(string FromNode, string ToNode, string FromName, string ToName, int TimesRun, int TimesWithin);
