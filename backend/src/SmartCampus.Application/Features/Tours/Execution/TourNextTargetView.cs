namespace SmartCampus.Application.Features.Tours.Execution;

/// <summary>Where Next would go: <c>POI</c> with its stop, or <c>END</c> (the end pose, or completion at the last POI).</summary>
public sealed record TourNextTargetView(string Kind, Guid? StopId, string? Name);
