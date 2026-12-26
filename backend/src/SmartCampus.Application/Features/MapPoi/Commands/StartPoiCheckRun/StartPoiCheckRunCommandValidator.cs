using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.StartPoiCheckRun;

public sealed class StartPoiCheckRunCommandValidator : AbstractValidator<StartPoiCheckRunCommand>
{
    public StartPoiCheckRunCommandValidator()
    {
        RuleFor(c => c.PoiRevisionId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}
