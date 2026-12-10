using System.Text.Json.Serialization;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Profile.Commands.SetMyAvatar;

public sealed class SetMyAvatarCommandValidator : AbstractValidator<SetMyAvatarCommand>
{
    public SetMyAvatarCommandValidator()
    {
        RuleFor(command => command.UserId).NotEmpty();
        RuleFor(command => command.Request).NotNull();
        When(command => command.Request is not null, () =>
            RuleFor(command => command.Request.AvatarUrl)
                .MaximumLength(1000)
                .OverridePropertyName(nameof(SetMyAvatarRequest.AvatarUrl)));
    }
}
