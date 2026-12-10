using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// <see cref="QuickTourWaitMinutes"/>: how long a quick Tour waits to be started (ADR-0053).
/// <see cref="EstimatedSpeedMetersPerSecond"/>: the speed <see cref="TourSchedule.EstimatedDurationSeconds"/> uses
/// (Tours:EstimatedSpeedMetersPerSecond), so the route form estimates an unsaved draft by the same rule
/// (web/src/features/administration/routes/route-estimate.ts).
/// </summary>
public sealed record TourShiftsView(IReadOnlyList<TourShiftDay> Days, int RecommendedMaxSeconds, int QuickTourWaitMinutes,
    double EstimatedSpeedMetersPerSecond = TourScheduleSettings.DefaultEstimatedSpeedMetersPerSecond);
