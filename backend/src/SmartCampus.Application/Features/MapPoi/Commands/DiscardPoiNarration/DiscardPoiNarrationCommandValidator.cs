using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiNarration;

public sealed class DiscardPoiNarrationCommandValidator : AbstractValidator<DiscardPoiNarrationCommand>
{
    public DiscardPoiNarrationCommandValidator()
    {
        RuleFor(command => command.RevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
