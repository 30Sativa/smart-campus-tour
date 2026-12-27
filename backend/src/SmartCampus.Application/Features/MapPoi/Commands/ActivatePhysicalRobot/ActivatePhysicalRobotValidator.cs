using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ActivatePhysicalRobot;

public sealed class ActivatePhysicalRobotValidator : AbstractValidator<ActivatePhysicalRobotCommand>
{
    public ActivatePhysicalRobotValidator()
    {
        RuleFor(command => command.RobotId).NotEmpty();
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedConfigVersion).GreaterThanOrEqualTo(1);
    }
}
