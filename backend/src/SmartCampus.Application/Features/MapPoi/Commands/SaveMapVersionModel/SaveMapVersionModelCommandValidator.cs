using FluentValidation;
using SmartCampus.Application.Features.MapPoi.MapModels;

namespace SmartCampus.Application.Features.MapPoi.Commands.SaveMapVersionModel;

public sealed class SaveMapVersionModelCommandValidator : AbstractValidator<SaveMapVersionModelCommand>
{
    public SaveMapVersionModelCommandValidator()
    {
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.MapVersionId).NotEmpty();
        RuleFor(command => command.Request).NotNull();
        When(command => command.Request is not null, () =>
        {
            RuleFor(command => command.Request.RequestId).NotEmpty();
            RuleFor(command => command.Request.ModelUrl).NotEmpty().MaximumLength(500);
            RuleFor(command => command.Request.Sha256).Must(sha => sha is { Length: 64 } && sha.All(Uri.IsHexDigit))
                .WithMessage("SHA-256 của file phải là 64 ký tự hex.");
            RuleFor(command => command.Request.SizeBytes).InclusiveBetween(1, MapVersionModels.MaxBytes)
                .WithMessage($"File mô hình phải từ 1 byte đến {MapVersionModels.MaxBytes / 1024 / 1024} MB.");
            RuleFor(command => command.Request.FitMethod).Must(fit => fit is MapVersionModels.Identity or MapVersionModels.Landmarks)
                .WithMessage("Cách khớp phải là IDENTITY hoặc LANDMARKS.");
            RuleFor(command => command.Request.Landmarks).Must(landmarks => landmarks is null || landmarks.Count == 0)
                .When(command => command.Request.FitMethod == MapVersionModels.Identity)
                .WithMessage("Khớp IDENTITY không nhận điểm mốc.");
            RuleFor(command => command.Request.Landmarks).NotEmpty()
                .When(command => command.Request.FitMethod == MapVersionModels.Landmarks)
                .WithMessage("Khớp LANDMARKS cần các cặp điểm mốc.");
            RuleFor(command => command.Request.Z0).Must(z => double.IsFinite(z) && Math.Abs(z) <= MapVersionModels.MaxZ0Meters)
                .WithMessage($"Dời Z phải trong khoảng ±{MapVersionModels.MaxZ0Meters} m.");
        });
    }
}
