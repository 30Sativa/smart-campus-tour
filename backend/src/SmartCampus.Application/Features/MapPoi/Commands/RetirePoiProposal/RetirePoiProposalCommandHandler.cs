using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;

public sealed class RetirePoiProposalCommandHandler(
    IPoiProposalRepository proposalRepository,
    IPoiVerificationRepository verificationRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    TimeProvider timeProvider)
    : IRequestHandler<RetirePoiProposalCommand, PoiProposalView>
{
    public Task<PoiProposalView> Handle(RetirePoiProposalCommand command, CancellationToken cancellationToken) =>
        PoiLifecycleChange.ApplyAsync(proposalRepository, verificationRepository, requestLock, dbContext, timeProvider,
            command.ActorUserId, command.ProposalId, command.Request, retire: true, cancellationToken);
}
