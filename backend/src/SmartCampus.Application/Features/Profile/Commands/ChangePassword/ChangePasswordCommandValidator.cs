using System.Text.Json.Serialization;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Profile.Commands.ChangePassword;

public sealed class ChangePasswordCommandValidator : AbstractValidator<ChangePasswordCommand>
{
    public ChangePasswordCommandValidator()
    {
        RuleFor(command => command.UserId).NotEmpty();
        RuleFor(command => command.Request).NotNull();
        When(command => command.Request is not null, () =>
        {
            RuleFor(command => command.Request.CurrentPassword)
                .NotEmpty()
                .MaximumLength(AccountPasswordPolicy.MaximumLength * 4)
                .OverridePropertyName(nameof(ChangePasswordRequest.CurrentPassword));
            RuleFor(command => command.Request.NewPassword)
                .Must(AccountPasswordPolicy.IsValid)
                .WithMessage("New password must contain 12 to 128 characters and must not be blank.")
                .OverridePropertyName(nameof(ChangePasswordRequest.NewPassword));
        });
    }
}
