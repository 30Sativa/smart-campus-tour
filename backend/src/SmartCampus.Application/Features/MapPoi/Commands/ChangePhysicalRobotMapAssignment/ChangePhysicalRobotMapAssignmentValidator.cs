using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ChangePhysicalRobotMapAssignmentValidator : AbstractValidator<ChangePhysicalRobotMapAssignmentCommand>
{
    public ChangePhysicalRobotMapAssignmentValidator()
    {
        RuleFor(x => x.RobotId).NotEmpty();
        RuleFor(x => x.ActorUserId).NotEmpty();
        RuleFor(x => x.RequestId).NotEmpty();
        RuleFor(x => x.ExpectedConfigVersion).GreaterThanOrEqualTo(1);
        RuleFor(x => x.MapVersionId).Must(value => value is null || value != Guid.Empty);
    }
}
