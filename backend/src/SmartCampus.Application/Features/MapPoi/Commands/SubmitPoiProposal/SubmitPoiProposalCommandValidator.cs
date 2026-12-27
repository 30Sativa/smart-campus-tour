using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.SubmitPoiProposal;

public sealed class SubmitPoiProposalCommandValidator : AbstractValidator<SubmitPoiProposalCommand>
{
    public SubmitPoiProposalCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
