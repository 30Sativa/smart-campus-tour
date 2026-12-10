using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ReloadPhysicalRobotMapCommandValidator : AbstractValidator<ReloadPhysicalRobotMapCommand>
{
    public ReloadPhysicalRobotMapCommandValidator()
    {
        RuleFor(command => command.RobotId).NotEmpty();
        RuleFor(command => command.ActorUserId).NotEmpty();
    }
}
