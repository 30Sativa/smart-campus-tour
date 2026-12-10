using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourSlots;

public sealed class GetTourSlotsQueryValidator : AbstractValidator<GetTourSlotsQuery>
{
    public GetTourSlotsQueryValidator()
    {
        RuleFor(q => q.RouteRevisionId).NotEmpty();
        RuleFor(q => q.RobotCode).NotEmpty().MaximumLength(100);
        RuleFor(q => q.From).NotEmpty();
        RuleFor(q => q.To).NotEmpty();
        RuleFor(q => q).Must(q => q.From <= q.To).WithMessage("Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.");
        RuleFor(q => q).Must(q => q.To.DayNumber - q.From.DayNumber < TourShiftDays.MaxDays).WithMessage($"Chỉ xem được tối đa {TourShiftDays.MaxDays} ngày.");
    }
}
