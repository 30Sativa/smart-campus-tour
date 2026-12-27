namespace SmartCampus.Application.Features.Tours.Narration;

/// <summary>The Tour now runs <see cref="RouteRevisionId"/>; <see cref="UpdatedStops"/> name the stops whose text changed.</summary>
public sealed record TourNarrationRefreshResult(Guid Id, Guid RouteRevisionId, int RouteRevisionNumber,
    IReadOnlyList<string> UpdatedStops);
