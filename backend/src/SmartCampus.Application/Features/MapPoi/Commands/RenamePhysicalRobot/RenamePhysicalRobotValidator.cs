using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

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
