using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeletePoiProposal;

public sealed class DeletePoiProposalCommandValidator : AbstractValidator<DeletePoiProposalCommand>
{
    public DeletePoiProposalCommandValidator()
    {
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.ProposalId).NotEmpty();
    }
}
