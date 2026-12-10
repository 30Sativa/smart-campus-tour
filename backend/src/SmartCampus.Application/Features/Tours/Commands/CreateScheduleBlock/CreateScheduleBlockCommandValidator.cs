using System.Globalization;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.CreateScheduleBlock;

public sealed class CreateScheduleBlockCommandValidator : AbstractValidator<CreateScheduleBlockCommand>
{
    public CreateScheduleBlockCommandValidator(TourScheduleSettings settings, TimeProvider clock)
    {
        RuleFor(c => c.Request.RequestId).NotEmpty();
        RuleFor(c => c.Request.Date).NotEmpty();
        RuleFor(c => c.Request.Date).Must(date => date >= TourSchedule.CampusDate(clock.GetUtcNow())).WithMessage("Không khoá được ngày đã qua.");
        RuleFor(c => c.Request.Reason).Must(reason => !string.IsNullOrWhiteSpace(reason)).WithMessage("Nhập lý do khoá.").MaximumLength(500);
        RuleFor(c => c.Request.ShiftCode).Must(code => code is null || settings.Shifts.Any(shift => shift.Code == code))
            .WithMessage("Ca này không có trong cấu hình.");
        // A shift still running may be closed (any Tour in it refuses the block); one already over shows "Đã qua" and is refused.
        RuleFor(c => c.Request).Must(input => settings.Shifts.SingleOrDefault(shift => shift.Code == input.ShiftCode) is not { } shift
                || TourSchedule.ShiftWindow(input.Date, shift).EndsAt > clock.GetUtcNow())
            .WithMessage("Ca này đã kết thúc, không khoá được nữa.");
    }
}
