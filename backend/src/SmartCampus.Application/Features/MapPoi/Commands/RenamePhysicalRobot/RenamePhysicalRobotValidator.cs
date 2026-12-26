using FluentValidation;
using SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;

namespace SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;

public sealed class RenamePhysicalRobotValidator : AbstractValidator<RenamePhysicalRobotCommand>
{
    public RenamePhysicalRobotValidator()
    {
        RuleFor(command => command.RobotId).NotEmpty();
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedConfigVersion).GreaterThanOrEqualTo(1);
        RuleFor(command => command.Request.DisplayName).ApplyRobotDisplayNameRules();
    }
}
