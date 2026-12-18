using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class DeactivatePhysicalRobotValidator : AbstractValidator<DeactivatePhysicalRobotCommand>
{
    public DeactivatePhysicalRobotValidator()
    {
        RuleFor(command => command.RobotId).NotEmpty();
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedConfigVersion).GreaterThanOrEqualTo(1);
        RuleFor(command => command.Request.Reason).Must(reason => !string.IsNullOrWhiteSpace(reason))
            .WithMessage("Cần nhập lý do ngừng sử dụng.").MaximumLength(500);
    }
}
