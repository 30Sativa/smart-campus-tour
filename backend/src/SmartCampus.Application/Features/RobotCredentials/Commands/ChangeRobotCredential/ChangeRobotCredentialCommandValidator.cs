using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed class ChangeRobotCredentialCommandValidator
    : AbstractValidator<ChangeRobotCredentialCommand>
{
    public ChangeRobotCredentialCommandValidator()
    {
        RuleFor(command => command.RobotCode).Must(IsRobotCode)
            .WithMessage("RobotCode must start with a letter or number and contain only letters, numbers, dot, underscore or hyphen (max 100 characters).");
        RuleFor(command => command.RequestId).NotEmpty();
        RuleFor(command => command.Source).Must(source => source is "WEB" or "CLI");
        RuleFor(command => command.ActorUserId).NotEmpty().When(command => command.Source == "WEB");
        RuleFor(command => command.ExpectedConfigVersion).GreaterThanOrEqualTo(1);
        RuleFor(command => command.ExpectedConfigVersion).NotNull().When(command => command.Source == "WEB");
        RuleFor(command => command.Reason).MaximumLength(500);
        RuleFor(command => command.Reason).NotEmpty()
            .When(command => command.Operation == RobotCredentialOperation.Revoke);
        RuleFor(command => command.Operation).IsInEnum();
    }


    private static bool IsRobotCode(string? value)
    {
        if (value is null) return false;
        var code = value.Trim();
        return code.Length is > 0 and <= 100 &&
            code[0] is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' &&
            code.All(character => char.IsAsciiLetterOrDigit(character) || character is '_' or '.' or '-');
    }
}
