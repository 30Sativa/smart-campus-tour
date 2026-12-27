using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;

public sealed class SetRobotNavCommandValidator : AbstractValidator<SetRobotNavCommand>
{
    public SetRobotNavCommandValidator()
    {
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}
