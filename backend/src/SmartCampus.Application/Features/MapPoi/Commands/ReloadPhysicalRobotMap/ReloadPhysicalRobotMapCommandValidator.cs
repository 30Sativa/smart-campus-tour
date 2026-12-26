using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReloadPhysicalRobotMap;

public sealed class ReloadPhysicalRobotMapCommandValidator : AbstractValidator<ReloadPhysicalRobotMapCommand>
{
    public ReloadPhysicalRobotMapCommandValidator()
    {
        RuleFor(command => command.RobotId).NotEmpty();
        RuleFor(command => command.ActorUserId).NotEmpty();
    }
}
