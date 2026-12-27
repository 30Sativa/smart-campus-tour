using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;

public sealed class RetirePoiProposalCommandValidator : AbstractValidator<RetirePoiProposalCommand>
{
    public RetirePoiProposalCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
