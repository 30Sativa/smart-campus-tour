using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// A configured shift on one day, for drawing the calendar before a route or robot is chosen. <see cref="Tours"/>, sent only
/// on the Admin schedule, lists the Tours not cancelled that stop the shift being closed; null when not asked for.
/// </summary>
public sealed record TourShiftView(string Code, string Name, DateTimeOffset StartsAt, DateTimeOffset EndsAt,
    DateTimeOffset TourStartsAt, string Time, int MaxDurationSeconds, TourShiftBlockView? Block,
    IReadOnlyList<TourShiftTourView>? Tours = null);
