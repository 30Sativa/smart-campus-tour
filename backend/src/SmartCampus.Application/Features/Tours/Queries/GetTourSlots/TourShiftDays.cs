using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourSlots;

/// <summary>The configured shifts of each day in a range, shared by the slot list and the shift calendar.</summary>
internal static class TourShiftDays
{
    public const int MaxDays = 31;

    public static TourShiftOnDay[][] Expand(TourScheduleSettings settings, DateOnly from, DateOnly to) =>
        Enumerable.Range(from.DayNumber, to.DayNumber - from.DayNumber + 1).Select(DateOnly.FromDayNumber)
            .Select(date => settings.Shifts.Select(shift => new TourShiftOnDay(date, shift)).ToArray()).ToArray();
}
