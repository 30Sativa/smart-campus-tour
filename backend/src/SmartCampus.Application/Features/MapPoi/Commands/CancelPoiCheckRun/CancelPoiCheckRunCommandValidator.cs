using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;

public sealed class CancelPoiCheckRunCommandValidator : AbstractValidator<CancelPoiCheckRunCommand>
{
    public CancelPoiCheckRunCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}
