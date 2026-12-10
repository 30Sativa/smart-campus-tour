using System.Text.Json.Serialization;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Accounts.Commands.ResetAccountPassword;

public sealed class ResetAccountPasswordCommandValidator : AbstractValidator<ResetAccountPasswordCommand>
{
    public ResetAccountPasswordCommandValidator()
    {
        RuleFor(command => command.Id).NotEmpty();
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.Request).NotNull();
        When(command => command.Request is not null, () =>
        {
            RuleFor(command => command.Request.NewPassword)
                .Must(AccountPasswordPolicy.IsValid)
                .WithMessage("New password must contain 12 to 128 characters and must not be blank.")
                .OverridePropertyName(nameof(ResetAccountPasswordRequest.NewPassword));
            RuleFor(command => command.Request.ExpectedRowVersion)
                .Must(AccountVersion.IsValid)
                .WithMessage("Expected row version is missing or malformed.")
                .OverridePropertyName(nameof(ResetAccountPasswordRequest.ExpectedRowVersion));
        });
    }
}
