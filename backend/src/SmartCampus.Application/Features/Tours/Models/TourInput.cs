using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

public sealed record TourInput(string Name, string? Description, Guid RouteId,
    DateTimeOffset ScheduledStartAt, string? FallbackVideoUrl,
    // ADR-0075 stage 2: null keeps the marks of the current video; a list replaces them.
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null);
