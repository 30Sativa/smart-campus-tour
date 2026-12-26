using SmartCampus.Application.Features.Tours.VideoMode;

namespace SmartCampus.Application.Features.Tours.Models;

public sealed record TourInput(string Name, string? Description, Guid RouteId,
    DateTimeOffset ScheduledStartAt, string? FallbackVideoUrl,
    // ADR-0075 stage 2: null keeps the marks of the current video; a list replaces them.
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null);
