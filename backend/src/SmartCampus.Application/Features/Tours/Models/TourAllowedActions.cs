using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// <see cref="Open"/> is Start with HoldAtStart (the robot's localization and motion readiness are shown, not required);
/// <see cref="Pause"/> stops the current leg; <see cref="Skip"/> skips the POI the robot would go to next;
/// <see cref="ContinueAfterRestart"/> takes the Tour back after a backend restart without a command (ADR-0087).
/// </summary>
public sealed record TourAllowedActions(TourActionAvailability Start, TourActionAvailability Next, TourActionAvailability EndEarly,
    TourActionAvailability RetryLeg, TourActionAvailability Reconcile, TourActionAvailability? Open = null,
    TourActionAvailability? Pause = null, TourActionAvailability? Skip = null, TourActionAvailability? ContinueAfterRestart = null);
