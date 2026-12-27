using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;

public sealed class CreateMapVersionCommandValidator : AbstractValidator<CreateMapVersionCommand>
{
    public CreateMapVersionCommandValidator()
    {
        RuleFor(command => command.Request.AreaKey).NotEmpty().MaximumLength(80)
            .Matches("^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$");
        RuleFor(command => command.Request.AreaName).NotEmpty().MaximumLength(150);
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.PackageBytes).NotEmpty()
            .Must(bytes => bytes.Length <= MapPackageValidator.MaxPackageBytes)
            .WithMessage($"Map package must not exceed {MapPackageValidator.MaxPackageBytes} bytes.");
    }
}
