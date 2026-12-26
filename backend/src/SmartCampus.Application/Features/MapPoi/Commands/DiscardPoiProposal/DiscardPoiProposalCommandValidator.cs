using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiProposal;

public sealed class DiscardPoiProposalCommandValidator : AbstractValidator<DiscardPoiProposalCommand>
{
    public DiscardPoiProposalCommandValidator()
    {
        RuleFor(command => command.Request.ExpectedRevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
