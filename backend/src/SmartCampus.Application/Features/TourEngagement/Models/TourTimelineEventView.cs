namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>
/// One persisted operational event on the Tour timeline. Built solely from real recorded TourEvents / TourStopVisits
/// without any fabricated events, viewer identity or question text (BR-42).
/// </summary>
public sealed record TourTimelineEventView(string Type, string Category, DateTimeOffset At, string? StopName = null,
    string? ReasonCode = null, string? Note = null, int? Votes = null);
