using FluentValidation;
using SmartCampus.Application.Features.MapPoi;

namespace SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;

public sealed class UploadScannedMapPackageCommandValidator : AbstractValidator<UploadScannedMapPackageCommand>
{
    public UploadScannedMapPackageCommandValidator()
    {
        RuleFor(c => c.RobotCode).NotEmpty();
        RuleFor(c => c.MappingSessionId).NotEmpty();
        RuleFor(c => c.PackageBytes).NotEmpty().Must(bytes => bytes.Length <= MapPackageValidator.MaxPackageBytes)
            .WithMessage($"Map package must not exceed {MapPackageValidator.MaxPackageBytes} bytes.");
    }
}
