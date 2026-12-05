using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

internal static class PoiProposalReadModelLoader
{
    public static PoiRevisionView ToRevisionView(PoiProposalRevision revision, PoiProposalSubmission? submission,
        PoiVerificationRecord? verification) => new(revision.Id, revision.RevisionNumber, revision.MapVersionId,
        revision.MapVersion.MapKey, revision.Name, revision.Purpose, revision.Description, revision.X, revision.Y,
        revision.Yaw, revision.CameraPreset, Convert.ToHexString(revision.NavigationFingerprint).ToLowerInvariant(),
        revision.CreatedByUserId, revision.CreatedAt, submission is not null, submission?.SubmittedAt,
        verification?.ResultCode ?? "NOT_CHECKED",
        verification?.ProposalRevisionId, verification?.VerificationMethod);

    public static async Task<PoiProposalView> LoadAsync(
        IPoiProposalRepository proposalRepository, IPoiVerificationRepository verificationRepository,
        PoiProposal proposal, PoiProposalRevision revision,
        CancellationToken cancellationToken)
    {
        var submitted = await proposalRepository.FindSubmissionAsync(revision.Id, cancellationToken);
        var verification = await verificationRepository.FindLatestVerificationByFingerprintAsync(
            proposal.Id, revision.NavigationFingerprint, cancellationToken);
        var view = new PoiRevisionView(revision.Id, revision.RevisionNumber, revision.MapVersionId,
            revision.MapVersion.MapKey, revision.Name, revision.Purpose, revision.Description,
            revision.X, revision.Y, revision.Yaw, revision.CameraPreset,
            Convert.ToHexString(revision.NavigationFingerprint).ToLowerInvariant(), revision.CreatedByUserId,
            revision.CreatedAt, submitted is not null, submitted?.SubmittedAt,
            verification?.ResultCode ?? "NOT_CHECKED",
            verification?.ProposalRevisionId, verification?.VerificationMethod);
        var results = await verificationRepository.ListVerificationRecordsAsync([proposal.Id], cancellationToken);
        var narrations = await proposalRepository.ListCurrentNarrationsAsync([proposal.Id], cancellationToken);
        var usedInRoute = (await proposalRepository.ListProposalsUsedInRoutesAsync([proposal.Id], cancellationToken))
            .Contains(proposal.Id);
        return ToProposalView(proposal, view, PoiProposalRules.HasPass(results), usedInRoute, PoiNarrationRules.Summary(narrations),
            await RetiredByNameAsync(proposalRepository, proposal, cancellationToken));
    }

    public static async Task<string?> RetiredByNameAsync(IPoiProposalRepository repository, PoiProposal proposal, CancellationToken ct) =>
        proposal is { RetiredAt: not null, RetiredByUserId: { } userId } ? await repository.FindUserFullNameAsync(userId, ct) : null;

    public static PoiProposalView ToProposalView(PoiProposal proposal, PoiRevisionView revision, bool hasPass, bool usedInRoute,
        PoiNarrationSummary narration, string? retiredByName) => new(proposal.Id, proposal.CurrentRevision,
        Convert.ToBase64String(proposal.RowVersion), proposal.CreatedAt, proposal.UpdatedAt, revision, proposal.SourcePoiId,
        PoiProposalRules.CanDiscard(proposal, usedInRoute), proposal.DiscardedAt, narration,
        PoiProposalRules.CanRetire(proposal, hasPass, usedInRoute), proposal.RetiredAt, PoiProposalRules.CanReactivate(proposal),
        proposal is { RetiredAt: { } at, RetiredByUserId: { } by } ? new ActorStamp(by, retiredByName ?? "", at) : null);
}
