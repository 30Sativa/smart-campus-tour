using System.Globalization;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>A shift on one campus day.</summary>
public sealed record TourShiftOnDay(DateOnly Date, TourShift Shift);
