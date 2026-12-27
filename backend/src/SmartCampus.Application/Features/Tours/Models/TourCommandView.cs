namespace SmartCampus.Application.Features.Tours.Models;

/// <summary><see cref="CancelRequested"/>: the Operator paused this leg and the robot has not reported its end yet.</summary>
public sealed record TourCommandView(Guid Id, string Kind, string State, string? Outcome, string? ReasonCode, bool CancelRequested = false);
