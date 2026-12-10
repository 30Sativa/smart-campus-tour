using SmartCampus.Application.Common.Models;
using FluentValidation;

namespace SmartCampus.Application.Features.Registrations;

public static class RegistrationCutoff
{
    public static bool IsClosed(DateTimeOffset scheduledStartAt, DateTimeOffset now, bool isShortNotice) =>
        now >= Tours.TourSchedule.RegistrationClosesAt(scheduledStartAt, isShortNotice);

    public static void EnsureNewRowsAllowed(SmartCampus.Domain.Entities.Tour tour, DateTimeOffset now)
    {
        if (IsClosed(tour.ScheduledStartAt, now, tour.IsShortNotice))
            throw new SmartCampus.Application.Common.Exceptions.ConflictException(tour.IsShortNotice
                ? "Đã tới giờ Tour nên không thể tạo đăng ký hoặc thêm điểm xem."
                : "Không thể tạo đăng ký hoặc thêm điểm xem trong 48 giờ trước giờ Tour.", "REGISTRATION_CUTOFF");
    }
}
