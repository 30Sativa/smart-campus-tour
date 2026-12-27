using FluentValidation;
using SmartCampus.Application.Features.MapPoi.Common;

namespace SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;

public sealed class SavePoiNarrationDraftCommandValidator : AbstractValidator<SavePoiNarrationDraftCommand>
{
    public SavePoiNarrationDraftCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        PoiNarrationRules.AddTextRules(RuleFor(command => command.Request.NarrationText));
    }
}
