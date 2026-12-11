using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>One stop whose POI is not usable as the route pins it.</summary>
public sealed record RouteStopPoiIssue(RouteRevisionStop Stop, string Code);

/// <summary>
/// Whether every POI a route revision pins is still "Đã kiểm" (ADR-0098). One rule for the route view, Tour create (through
/// the view's eligibility issues) and the route test run:
/// <list type="bullet">
/// <item><see cref="VerificationRequiredCode"/>: the pinned POI revision has no effective PASS for its navigation fingerprint.</item>
/// <item><see cref="MovedCode"/>: the POI's current revision has another navigation fingerprint (map, pose or camera preset)
/// than the stop pins. That is the same fingerprint that sends the POI itself back to "chờ kiểm", so the moment a POI moves
/// the route stops being PASS; Staff saves a new route revision on the new POI revision and it is tested again.</item>
/// <item><see cref="RetiredCode"/>: the POI was retired or discarded (ADR-0062).</item>
/// </list>
/// </summary>
public sealed record RoutePoiStatus(IReadOnlyDictionary<Guid, Guid> ProposalByStop, IReadOnlyList<PoiProposal> Proposals,
    IReadOnlyList<RouteStopPoiIssue> Issues)
{
    public const string VerificationRequiredCode = "POI_VERIFICATION_REQUIRED";
    public const string MovedCode = "POI_MOVED";
    public const string RetiredCode = "POI_RETIRED";

    public bool AnyMoved => Issues.Any(issue => issue.Code == MovedCode);

    /// <summary>The view's <c>EligibilityIssues</c> entries: "{code}:{poiRevisionId}" for missing PASS and moved POIs.</summary>
    public IReadOnlyList<string> EligibilityIssues => Issues
        .Where(issue => issue.Code is VerificationRequiredCode or MovedCode)
        .Select(issue => $"{issue.Code}:{issue.Stop.PoiProposalRevisionId:D}").ToArray();

    /// <summary>The stops that are not "Đã kiểm", each once, in stop order.</summary>
    public IReadOnlyList<RouteRevisionStop> UnverifiedStops => Issues.Select(issue => issue.Stop)
        .DistinctBy(stop => stop.Id).OrderBy(stop => stop.StopOrder).ToArray();

    public static async Task<RoutePoiStatus> EvaluateAsync(IRouteRevisionRepository repo, IReadOnlyList<RouteRevisionStop> stops,
        CancellationToken ct)
    {
        var issues = new List<RouteStopPoiIssue>();
        var proposalByStop = new Dictionary<Guid, Guid>();
        var pinned = new Dictionary<Guid, PoiProposalRevision>();
        foreach (var stop in stops)
        {
            var poi = await repo.FindPoiRevisionAsync(stop.PoiProposalRevisionId, ct);
            if (poi is not null)
            {
                proposalByStop[stop.Id] = poi.ProposalId;
                pinned[stop.Id] = poi;
            }
            var source = await repo.FindPoiVerificationAsync(stop.SourcePoiVerificationRecordId, ct);
            var latestPoiResult = poi is null ? null : await repo.GetEffectivePoiVerificationAsync(poi.ProposalId, poi.NavigationFingerprint, ct);
            if (poi is null || source is null || source.ResultCode != "PASS" || latestPoiResult is null || latestPoiResult.ResultCode != "PASS")
                issues.Add(new(stop, VerificationRequiredCode));
        }

        var proposals = await repo.FindPoiProposalsAsync(proposalByStop.Values.Distinct().ToArray(), ct);
        var byId = proposals.ToDictionary(proposal => proposal.Id);
        foreach (var stop in stops)
            if (proposalByStop.TryGetValue(stop.Id, out var proposalId) && byId.TryGetValue(proposalId, out var proposal) &&
                (proposal.RetiredAt is not null || proposal.DiscardedAt is not null))
                issues.Add(new(stop, RetiredCode));

        // Only a POI with a newer revision than the pinned one can have moved; most routes read nothing more here.
        var newer = pinned.Values.Where(poi => byId.TryGetValue(poi.ProposalId, out var proposal) && proposal.CurrentRevision != poi.RevisionNumber)
            .Select(poi => poi.ProposalId).Distinct().ToArray();
        if (newer.Length > 0)
        {
            var current = (await repo.FindCurrentPoiRevisionsAsync(newer, ct)).ToDictionary(revision => revision.ProposalId);
            foreach (var stop in stops)
                if (pinned.TryGetValue(stop.Id, out var poi) && current.TryGetValue(poi.ProposalId, out var now) &&
                    !CryptographicOperations.FixedTimeEquals(now.NavigationFingerprint, stop.PoiNavigationFingerprint))
                    issues.Add(new(stop, MovedCode));
        }
        return new(proposalByStop, proposals, issues);
    }
}
