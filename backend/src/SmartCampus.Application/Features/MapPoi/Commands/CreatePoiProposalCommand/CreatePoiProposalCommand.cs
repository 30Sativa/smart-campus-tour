using SmartCampus.Application.Common.Models;
using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record CreatePoiProposalCommand(Guid ActorUserId, CreatePoiProposalRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;

public sealed class CreatePoiProposalCommandValidator : AbstractValidator<CreatePoiProposalCommand>
{
    public CreatePoiProposalCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.Draft.MapVersionId).NotEmpty();
        MapPoiValidationRules.AddDraftRules(RuleFor(command => command.Request.Draft));
        // ADR-0079: a POI made with the form is created with its first narration draft.
        RuleFor(command => command.Request.Narration)
            .Must(narration => !string.IsNullOrWhiteSpace(narration?.NarrationText))
            .WithMessage(MapPoiErrorCodes.NarrationRequiredMessage)
            .WithErrorCode(MapPoiErrorCodes.NarrationRequired);
        When(command => !string.IsNullOrWhiteSpace(command.Request.Narration?.NarrationText),
            () => PoiNarrationRules.AddTextRules(RuleFor(command => command.Request.Narration!.NarrationText)));
    }
}

public sealed class CreatePoiProposalCommandHandler(
    IMapVersionRepository mapRepository,
    IPoiProposalRepository proposalRepository,
    IPoiVerificationRepository verificationRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    MapPoiSettings settings,
    RouteRuleSettings routeRules,
    TimeProvider timeProvider)
    : IRequestHandler<CreatePoiProposalCommand, PoiProposalView>
{
    public async Task<PoiProposalView> Handle(CreatePoiProposalCommand command, CancellationToken cancellationToken)
    {
        var draft = MapPoiValidationRules.Normalize(command.Request.Draft);
        var draftHash = RequestPayloadHash.Compute(draft);
        var narrationText = command.Request.Narration!.NarrationText.Trim();
        var requestHash = RequestPayloadHash.Compute(new { command.Request.RequestId, Draft = draft, Narration = narrationText });
        await requestLock.LockRequestAsync(command.ActorUserId, command.Request.RequestId, "poi-create", cancellationToken);
        var prior = await proposalRepository.FindProposalCreateRequestAsync(command.ActorUserId, command.Request.RequestId, cancellationToken);
        if (prior is not null)
        {
            MapPoiRequestIdempotency.EnsureSameRequest(prior.CreateRequestHash, requestHash);
            return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, prior,
                await proposalRepository.FindCurrentRevisionAsync(prior.Id, cancellationToken) ?? throw new ConflictException("The proposal has no revision."),
                cancellationToken);
        }

        var map = await mapRepository.FindMapVersionAsync(draft.MapVersionId, includePackage: true, cancellationToken)
            ?? throw new NotFoundException("Map version", draft.MapVersionId);
        await mapRepository.LockMapPreparationStateAsync(map.Id, cancellationToken);
        await MapRetirement.EnsureActiveAsync(mapRepository, map.Id, cancellationToken);
        (await MapPreparationEligibility.LoadAsync(mapRepository, map, cancellationToken)).EnsureCanUse();
        PoiProposalRules.ValidateWrittenPosition(map, draft, settings);
        await PoiProposalRules.EnsureApartFromOtherPoisAsync(proposalRepository, map.Id, null, draft.X, draft.Y, routeRules, cancellationToken);
        var now = timeProvider.GetUtcNow();
        var proposal = new PoiProposal
        {
            Id = Guid.NewGuid(),
            CreatedByUserId = command.ActorUserId,
            CreateRequestId = command.Request.RequestId,
            CreateRequestHash = requestHash,
            CurrentRevision = 1,
            CreatedAt = now
        };
        var revision = PoiProposalRules.CreateRevision(proposal.Id, 1, command.ActorUserId, command.Request.RequestId, draftHash, draft, now);
        revision.MapVersion = map;
        proposalRepository.Add(proposal);
        proposalRepository.Add(revision);
        proposalRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = "POI_PROPOSAL_CREATED",
            EntityType = "PoiProposal",
            EntityId = proposal.Id.ToString("D"),
            ResultCode = "DRAFT",
            DataJson = JsonSerializer.Serialize(new { revision = revision.RevisionNumber, mapVersionId = map.Id, revision.MapVersion.MapKey }),
            OccurredAt = now
        });
        // ADR-0079: the POI and its first narration draft are saved together, so a failure leaves neither.
        var narration = PoiNarrationRules.NewDraft(proposal.Id, 1, narrationText, command.ActorUserId, now);
        proposalRepository.Add(narration);
        proposalRepository.AddAuditLog(PoiNarrationRules.DraftAudit(command.ActorUserId, narration, "CREATE", now));
        // SQL rowversion is generated by the database; flush inside the surrounding
        // transaction so the returned draft can be safely edited.
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiProposalReadModelLoader.LoadAsync(proposalRepository, verificationRepository, proposal, revision, cancellationToken);
    }


}
