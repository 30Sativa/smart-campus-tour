using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Tours.Commands.ChangeTourCapacity;

public sealed class ChangeTourCapacityCommandValidator : AbstractValidator<ChangeTourCapacityCommand>
{
    public ChangeTourCapacityCommandValidator(TourScheduleSettings settings)
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c.Request).NotNull();
        When(c => c.Request is not null, () =>
        {
            RuleFor(c => c.Request.RequestId).NotEmpty();
            RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
            RuleFor(c => c.Request.Capacity).InclusiveBetween(1, settings.MaxCapacity)
                .WithMessage($"Sức chứa phải từ 1 đến {settings.MaxCapacity} chỗ.");
        });
    }
}
