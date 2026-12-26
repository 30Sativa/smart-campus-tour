using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiProposals;

public sealed class ListPoiProposalsQueryHandler(IPoiProposalRepository proposalRepository, IPoiVerificationRepository verificationRepository)
    : IRequestHandler<ListPoiProposalsQuery, IReadOnlyList<PoiProposalView>>
{
    public async Task<IReadOnlyList<PoiProposalView>> Handle(ListPoiProposalsQuery query, CancellationToken ct)
    {
        var proposals = await proposalRepository.ListProposalsAsync(query.MapVersionId, ct);
        if (proposals.Count == 0) return [];

        // Load page-wide related data once; per-proposal EF reads turn this list into an N+1 query path.
        var proposalIds = proposals.Select(proposal => proposal.Id).ToArray();
        var revisions = await proposalRepository.ListCurrentRevisionsAsync(proposalIds, ct);
        var verifications = await verificationRepository.ListVerificationRecordsAsync(proposalIds, ct);
        var narrationsByProposal = (await proposalRepository.ListCurrentNarrationsAsync(proposalIds, ct))
            .ToLookup(narration => narration.ProposalId);
        var effectiveByFingerprint = verifications
            .GroupBy(record => (record.ProposalRevision.ProposalId, Fingerprint: Convert.ToHexString(record.NavigationFingerprint)))
            .ToDictionary(group => group.Key, group => group
                .OrderByDescending(record => record.ProposalRevision.RevisionNumber)
                .ThenByDescending(record => record.CheckedAt).ThenByDescending(record => record.Id).First());
        var revisionByProposal = revisions.ToDictionary(revision => revision.ProposalId);
        var passedProposals = verifications.Where(record => record.ResultCode == "PASS")
            .Select(record => record.ProposalRevision.ProposalId).ToHashSet();
        var usedInRoutes = await proposalRepository.ListProposalsUsedInRoutesAsync(proposalIds, ct);
        var routesByProposal = (await proposalRepository.ListRoutesUsingProposalsAsync(proposalIds, ct))
            .ToLookup(use => use.ProposalId, use => use.RouteName);
        var result = new List<PoiProposalView>(proposals.Count);
        foreach (var proposal in proposals)
        {
            if (!revisionByProposal.TryGetValue(proposal.Id, out var revision))
                throw new InvalidOperationException("A POI proposal has no current revision.");
            effectiveByFingerprint.TryGetValue((proposal.Id, Convert.ToHexString(revision.NavigationFingerprint)), out var verification);
            var submission = revision.PoiProposalSubmission;
            var view = PoiProposalReadModelLoader.ToRevisionView(revision, submission, verification);
            // Retired POIs are few, so their retirer's name is read one at a time.
            result.Add(PoiProposalReadModelLoader.ToProposalView(proposal, view, passedProposals.Contains(proposal.Id),
                usedInRoutes.Contains(proposal.Id), PoiNarrationRules.Summary(narrationsByProposal[proposal.Id]),
                await PoiProposalReadModelLoader.RetiredByNameAsync(proposalRepository, proposal, ct),
                routesByProposal[proposal.Id].ToArray()));
        }
        return result;
    }
}
