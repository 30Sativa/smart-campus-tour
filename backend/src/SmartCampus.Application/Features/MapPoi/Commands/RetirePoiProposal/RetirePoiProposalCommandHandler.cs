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
