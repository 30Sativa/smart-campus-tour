using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;

public sealed class ApprovePoiNarrationCommandValidator : AbstractValidator<ApprovePoiNarrationCommand>
{
    public ApprovePoiNarrationCommandValidator()
    {
        RuleFor(command => command.RevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
