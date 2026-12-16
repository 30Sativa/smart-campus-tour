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
    /// <summary>
    /// <paramref name="verification"/> is the effective result for the revision's navigation fingerprint (newest revision,
    /// then newest check). <paramref name="hasOwnResult"/> defaults to "the effective result was recorded on this revision",
    /// which is exact for the current revision because no newer revision exists; history passes the exact value.
    /// <paramref name="isCurrent"/>: only the current revision can be waiting for Technical Staff.
    /// </summary>
    public static PoiRevisionView ToRevisionView(PoiProposalRevision revision, PoiProposalSubmission? submission,
        PoiVerificationRecord? verification, bool? hasOwnResult = null, bool isCurrent = true)
    {
        var own = hasOwnResult ?? verification?.ProposalRevisionId == revision.Id;
        // The rule ListSubmittedVerificationQueueAsync applies, so Staff and Technical Staff read the same state.
        var awaiting = isCurrent && submission is not null && !own && verification?.ResultCode != "PASS";
        var previous = verification is { ResultCode: "FAIL" } && verification.ProposalRevisionId != revision.Id &&
            (verification.ProposalRevision is null || verification.ProposalRevision.RevisionNumber < revision.RevisionNumber)
                ? new PoiPreviousResultView(verification.CheckedAt, verification.Reason)
                : null;
        return new(revision.Id, revision.RevisionNumber, revision.MapVersionId,
            revision.MapVersion.MapKey, revision.Name, revision.Purpose, revision.Description, revision.X, revision.Y,
            revision.Yaw, revision.CameraPreset, Convert.ToHexString(revision.NavigationFingerprint).ToLowerInvariant(),
            revision.CreatedByUserId, revision.CreatedAt, submission is not null, submission?.SubmittedAt,
            verification?.ResultCode ?? "NOT_CHECKED",
            verification?.ProposalRevisionId, verification?.VerificationMethod, awaiting, previous);
    }

    public static async Task<PoiProposalView> LoadAsync(
        IPoiProposalRepository proposalRepository, IPoiVerificationRepository verificationRepository,
        PoiProposal proposal, PoiProposalRevision revision,
        CancellationToken cancellationToken)
    {
        var submitted = await proposalRepository.FindSubmissionAsync(revision.Id, cancellationToken);
        var verification = await verificationRepository.FindLatestVerificationByFingerprintAsync(
            proposal.Id, revision.NavigationFingerprint, cancellationToken);
        var view = ToRevisionView(revision, submitted, verification);
        var results = await verificationRepository.ListVerificationRecordsAsync([proposal.Id], cancellationToken);
        var narrations = await proposalRepository.ListCurrentNarrationsAsync([proposal.Id], cancellationToken);
        var usedInRoute = (await proposalRepository.ListProposalsUsedInRoutesAsync([proposal.Id], cancellationToken))
            .Contains(proposal.Id);
        var routes = (await proposalRepository.ListRoutesUsingProposalsAsync([proposal.Id], cancellationToken))
            .Select(use => use.RouteName).ToArray();
        return ToProposalView(proposal, view, PoiProposalRules.HasPass(results), usedInRoute, PoiNarrationRules.Summary(narrations),
            await RetiredByNameAsync(proposalRepository, proposal, cancellationToken), routes);
    }

    public static async Task<string?> RetiredByNameAsync(IPoiProposalRepository repository, PoiProposal proposal, CancellationToken ct) =>
        proposal is { RetiredAt: not null, RetiredByUserId: { } userId } ? await repository.FindUserFullNameAsync(userId, ct) : null;

    public static PoiProposalView ToProposalView(PoiProposal proposal, PoiRevisionView revision, bool hasPass, bool usedInRoute,
        PoiNarrationSummary narration, string? retiredByName, IReadOnlyList<string>? routeNames = null) => new(proposal.Id, proposal.CurrentRevision,
        Convert.ToBase64String(proposal.RowVersion), proposal.CreatedAt, proposal.UpdatedAt, revision, proposal.SourcePoiId,
        PoiProposalRules.CanDiscard(proposal, usedInRoute), proposal.DiscardedAt, narration,
        PoiProposalRules.CanRetire(proposal, hasPass, usedInRoute), proposal.RetiredAt, PoiProposalRules.CanReactivate(proposal),
        proposal is { RetiredAt: { } at, RetiredByUserId: { } by } ? new ActorStamp(by, retiredByName ?? "", at) : null,
        // ADR-0102: the route names are the delete rule; usedInRoute (the same table) is checked too in case they were not read.
        CanDelete: !usedInRoute && (routeNames?.Count ?? 0) == 0, DeleteBlockedBy: routeNames ?? Array.Empty<string>());
}
