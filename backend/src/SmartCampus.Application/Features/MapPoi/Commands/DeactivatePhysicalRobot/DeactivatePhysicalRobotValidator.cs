using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeactivatePhysicalRobot;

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
