using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary><see cref="Tours"/>: as on <see cref="TourShiftView"/>, for closing the whole day.</summary>
public sealed record TourShiftDay(DateOnly Date, IReadOnlyList<TourShiftView> Shifts, IReadOnlyList<TourShiftTourView>? Tours = null);
