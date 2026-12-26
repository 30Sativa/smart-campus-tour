using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.UploadEditedMapPackage;

public sealed class UploadEditedMapPackageCommandValidator : AbstractValidator<UploadEditedMapPackageCommand>
{
    public UploadEditedMapPackageCommandValidator()
    {
        RuleFor(c => c.SourceMapVersionId).NotEmpty();
        RuleFor(c => c.RequestId).NotEmpty();
        RuleFor(c => c.PackageBytes).NotEmpty().Must(bytes => bytes.Length <= MapPackageValidator.MaxPackageBytes)
            .WithMessage($"Map package must not exceed {MapPackageValidator.MaxPackageBytes} bytes.");
    }
}
