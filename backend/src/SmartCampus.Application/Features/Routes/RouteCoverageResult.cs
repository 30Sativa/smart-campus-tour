namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// The applied result of a voting route. <c>EffectiveRunId</c> is the newest run behind <c>Status</c>: the newest FAIL,
/// the newest PASS that the coverage rests on, or null before any run.
/// </summary>
public sealed record RouteCoverageResult(string Status, Guid? EffectiveRunId, IReadOnlyList<RouteLeg> Required,
    IReadOnlyList<RouteLeg> Missing);
