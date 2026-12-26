using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ConfirmPoiCheckCamera;

public sealed class ConfirmPoiCheckCameraCommandValidator : AbstractValidator<ConfirmPoiCheckCameraCommand>
{
    public ConfirmPoiCheckCameraCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.Note).MaximumLength(1000);
        RuleFor(c => c.PhotoUrl).MaximumLength(500);
    }
}
