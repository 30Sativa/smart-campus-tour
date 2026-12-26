using FluentValidation;

namespace SmartCampus.Application.Features.Mapping.Commands.StartMappingSession;

public sealed class StartMappingSessionCommandValidator : AbstractValidator<StartMappingSessionCommand>
{
    public StartMappingSessionCommandValidator()
    {
        RuleFor(c => c.RequestId).NotEmpty();
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c).Must(c => string.IsNullOrWhiteSpace(c.AreaKey) != (c.NewArea is null))
            .WithName("areaKey").WithMessage("Chọn một khu vực có sẵn hoặc tạo khu vực mới, không cả hai.");
        RuleFor(c => c.AreaKey!).MaximumLength(80).When(c => !string.IsNullOrWhiteSpace(c.AreaKey));
        RuleFor(c => c.NewArea!.AreaKey).NotEmpty().MaximumLength(80).Matches("^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
            .When(c => c.NewArea is not null);
        RuleFor(c => c.NewArea!.DisplayName).NotEmpty().MaximumLength(150).When(c => c.NewArea is not null);
    }
}
