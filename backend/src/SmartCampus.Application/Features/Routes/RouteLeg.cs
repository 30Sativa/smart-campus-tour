namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// One leg of a voting route, by <c>StopOrder</c>: <c>From</c> null is the start, <c>To</c> null is the end (ADR-0065).
/// </summary>
public sealed record RouteLeg(int? From, int? To);
