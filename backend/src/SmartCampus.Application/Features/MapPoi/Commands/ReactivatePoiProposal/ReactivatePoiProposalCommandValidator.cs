using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReactivatePoiProposal;

public sealed class ReactivatePoiProposalCommandValidator : AbstractValidator<ReactivatePoiProposalCommand>
{
    public ReactivatePoiProposalCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
