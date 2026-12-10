using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ReactivatePoiProposalCommandHandler(
    IPoiProposalRepository proposalRepository,
    IPoiVerificationRepository verificationRepository,
    IMapVersionRepository mapRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    RouteRuleSettings routeRules,
    TimeProvider timeProvider)
    : IRequestHandler<ReactivatePoiProposalCommand, PoiProposalView>
{
    public Task<PoiProposalView> Handle(ReactivatePoiProposalCommand command, CancellationToken cancellationToken) =>
        PoiLifecycleChange.ApplyAsync(proposalRepository, verificationRepository, requestLock, dbContext, timeProvider,
            command.ActorUserId, command.ProposalId, command.Request, retire: false, cancellationToken, EnsureApartAsync);

    // ADR-0084: a POI placed next to this one while it was retired keeps its spot. Lock order: request, proposal, map,
    // the same as a revision.
    private async Task EnsureApartAsync(PoiProposal proposal, PoiProposalRevision revision, CancellationToken cancellationToken)
    {
        await mapRepository.LockMapPreparationStateAsync(revision.MapVersionId, cancellationToken);
        await PoiProposalRules.EnsureApartFromOtherPoisAsync(proposalRepository, revision.MapVersionId, proposal.Id,
            revision.X, revision.Y, routeRules, cancellationToken);
    }
}
