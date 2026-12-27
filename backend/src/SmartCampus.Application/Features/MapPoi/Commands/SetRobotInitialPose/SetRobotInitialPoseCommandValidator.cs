using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotInitialPose;

public sealed class SetRobotInitialPoseCommandValidator : AbstractValidator<SetRobotInitialPoseCommand>
{
    public SetRobotInitialPoseCommandValidator()
    {
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c.YawDeg).InclusiveBetween(-360m, 360m)
            .WithMessage("Góc hướng (yawDeg) phải nằm trong khoảng -360 đến 360 độ.");
        RuleFor(c => c.Source).Must(source => source is null or InitialPoseSources.Manual or InitialPoseSources.LastSaved)
            .WithMessage("Nguồn vị trí (source) chỉ nhận manual hoặc lastSaved.");
    }
}
