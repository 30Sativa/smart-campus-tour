using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;

public sealed class RegisterPhysicalRobotCommandValidator : AbstractValidator<RegisterPhysicalRobotCommand>
{
    public RegisterPhysicalRobotCommandValidator()
    {
        RuleFor(command => command.Request.DisplayName).ApplyRobotDisplayNameRules();
        RuleFor(command => command.ActorUserId).NotEmpty();
    }
}
