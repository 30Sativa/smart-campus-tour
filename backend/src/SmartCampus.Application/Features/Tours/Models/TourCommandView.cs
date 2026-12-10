using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary><see cref="CancelRequested"/>: the Operator paused this leg and the robot has not reported its end yet.</summary>
public sealed record TourCommandView(Guid Id, string Kind, string State, string? Outcome, string? ReasonCode, bool CancelRequested = false);
