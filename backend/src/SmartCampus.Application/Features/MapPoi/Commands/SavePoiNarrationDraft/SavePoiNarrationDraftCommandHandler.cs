using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;

public sealed class SavePoiNarrationDraftCommandHandler(
    IPoiProposalRepository proposalRepository,
    IMapPoiRequestLock requestLock,
    IApplicationDbContext dbContext,
    TimeProvider timeProvider)
    : IRequestHandler<SavePoiNarrationDraftCommand, PoiNarrationRevisionView>
{
    public async Task<PoiNarrationRevisionView> Handle(SavePoiNarrationDraftCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var text = request.NarrationText.Trim();
        // A POI narration carries no fallback video any more; the request field is ignored and the column kept NULL.
        string? videoUrl = null;
        var requestHash = RequestPayloadHash.Compute(new
        {
            Operation = "DRAFT", command.ProposalId, request.ExpectedRowVersion, text, videoUrl
        });
        await requestLock.LockRequestAsync(command.ActorUserId, request.RequestId, PoiNarrationRules.LockOperation, cancellationToken);
        var replay = await PoiNarrationRules.ReplayAsync(proposalRepository, command.ActorUserId, request.RequestId, requestHash, cancellationToken);
        if (replay is not null) return replay;

        var proposal = await PoiNarrationRules.LockWritableProposalAsync(proposalRepository, command.ProposalId, cancellationToken);
        var draft = await proposalRepository.FindNarrationInStateAsync(proposal.Id, PoiNarrationStates.Draft, cancellationToken);
        var now = timeProvider.GetUtcNow();
        string operation;
        if (draft is null)
        {
            // The caller expected a draft that has since been approved or discarded.
            if (request.ExpectedRowVersion is not null) throw PoiNarrationRules.StaleVersion();
            operation = "CREATE";
            draft = PoiNarrationRules.NewDraft(proposal.Id,
                await proposalRepository.GetLastNarrationNumberAsync(proposal.Id, cancellationToken) + 1, text, command.ActorUserId, now);
            proposalRepository.Add(draft);
        }
        else
        {
            // Editing needs the version the editor saw, so two Staff never overwrite each other silently.
            if (request.ExpectedRowVersion is null) throw PoiNarrationRules.StaleVersion();
            PoiNarrationRules.EnsureRowVersion(draft, request.ExpectedRowVersion);
            operation = "EDIT";
            draft.NarrationText = text;
            draft.FallbackVideoUrl = videoUrl;
            draft.LastEditedByUserId = command.ActorUserId;
            draft.LastEditedAt = now;
        }

        proposalRepository.Add(PoiNarrationRules.Receipt(command.ActorUserId, request.RequestId, requestHash, operation, draft.Id, now));
        proposalRepository.AddAuditLog(PoiNarrationRules.DraftAudit(command.ActorUserId, draft, operation, now));
        // The caller needs the new SQL rowversion and the editor's name in the returned view.
        await dbContext.SaveChangesAsync(cancellationToken);
        return await PoiNarrationRules.LoadViewAsync(proposalRepository, draft.Id, cancellationToken);
    }
}
