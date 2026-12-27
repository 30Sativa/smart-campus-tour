namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>One leg of a revision with how often robots drove it on the same map version (ADR-0098).</summary>
public sealed record RobotLegEvidenceCount(string FromNode, string ToNode, int TimesRun, int TimesWithin);
