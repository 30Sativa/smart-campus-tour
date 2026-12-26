using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Queries.GetTourSlots;
using SmartCampus.Application.Features.Tours.Scheduling;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourShifts;

public sealed class GetTourShiftsQueryHandler(TourScheduleSettings settings, IScheduleBlockRepository blocks) : IRequestHandler<GetTourShiftsQuery, TourShiftsView>
{
    public async Task<TourShiftsView> Handle(GetTourShiftsQuery query, CancellationToken ct)
    {
        var active = await blocks.ListActiveAsync(query.From, query.To, ct);
        var tours = query.IncludeTours
            ? await blocks.ListToursInWindowAsync(TourSchedule.DayWindow(query.From).StartsAt, TourSchedule.DayWindow(query.To).EndsAt, ct)
            : null;
        return new TourShiftsView(TourShiftDays.Expand(settings, query.From, query.To).Select(day =>
        {
            var (dayStart, dayEnd) = TourSchedule.DayWindow(day[0].Date);
            return new TourShiftDay(day[0].Date, day.Select(item =>
            {
                var (startsAt, endsAt) = TourSchedule.ShiftWindow(item.Date, item.Shift);
                return new TourShiftView(item.Shift.Code, item.Shift.Name, startsAt, endsAt, TourSchedule.TourStart(item.Date, item.Shift),
                    item.Shift.Start.Add(TourSchedule.ReservationBuffer).ToString("HH\\:mm"), TourSchedule.MaxDurationSeconds(item.Shift),
                    TourSchedule.BlockOf(active, item), Occupying(tours, startsAt, endsAt));
            }).ToArray(), Occupying(tours, dayStart, dayEnd));
        }).ToArray(), settings.RecommendedMaxSeconds, (int)settings.ShortNoticeMinLead.TotalMinutes,
            settings.EstimatedSpeedMetersPerSecond);
    }

    private static TourShiftTourView[]? Occupying(IReadOnlyList<ScheduleBlockingTour>? tours, DateTimeOffset startsAt, DateTimeOffset endsAt) =>
        tours?.Where(tour => tour.Occupies(startsAt, endsAt)).Select(tour => new TourShiftTourView(tour.Id, tour.Name, tour.ScheduledStartAt,
            tour.State, tour.IsShortNotice, TourSchedule.RegistrationClosesAt(tour.ScheduledStartAt, tour.IsShortNotice))).ToArray();
}
