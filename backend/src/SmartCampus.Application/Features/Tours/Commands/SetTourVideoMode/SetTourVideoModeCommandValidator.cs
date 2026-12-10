using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SetTourVideoMode;

public sealed class SetTourVideoModeCommandValidator : AbstractValidator<SetTourVideoModeCommand>
{
    public const int MaxReasonLength = 500;

    public SetTourVideoModeCommandValidator()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c.Mode).Must(mode => mode is TourVideoModes.Live or TourVideoModes.Fallback)
            .WithMessage($"Chế độ video phải là {TourVideoModes.Live} hoặc {TourVideoModes.Fallback}.");
        RuleFor(c => c.Reason).Must(reason => !string.IsNullOrWhiteSpace(reason) && reason.Trim().Length <= MaxReasonLength)
            .WithMessage($"Lý do phải có từ 1 đến {MaxReasonLength} ký tự.");
    }
}
