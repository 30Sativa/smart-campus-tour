using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

internal static class RouteRevisionMapper
{
    /// <summary>
    /// Without <paramref name="schedule"/> the view reports ScheduleFit UNKNOWN and no expected length; every handler that
    /// returns the view to a screen passes it.
    /// </summary>
    public static async Task<RouteRevisionView> Load(IRouteRevisionRepository repo, Guid routeId, Guid revisionId, bool history, CancellationToken ct,
        Tours.TourScheduleSettings? schedule = null)
    {
        var route = await repo.FindRouteAsync(routeId, ct) ?? throw new NotFoundException("Versioned route", routeId);
        var revision = await repo.FindRevisionAsync(revisionId, ct) ?? throw new NotFoundException("Route revision", revisionId);
        var map = await repo.GetMapAsync(revision.MapVersionId, ct) ?? throw new NotFoundException("Map version", revision.MapVersionId);
        var stops = await repo.GetStopsAsync(revision.Id, ct);
        // ADR-0098: one rule for "every pinned POI is still Đã kiểm", shared with the route test run.
        var poiStatus = await RoutePoiStatus.EvaluateAsync(repo, stops, ct);
        var eligibilityIssues = poiStatus.EligibilityIssues;
        var proposalByStop = poiStatus.ProposalByStop;
        // ADR-0060: approving new wording does not change a saved revision; say which stops have newer approved text.
        var approvedNarration = (await repo.GetApprovedNarrationsAsync(proposalByStop.Values.Distinct().ToArray(), ct))
            .ToDictionary(narration => narration.ProposalId);
        int? NewerNarration(RouteRevisionStop stop) =>
            proposalByStop.TryGetValue(stop.Id, out var proposal) && approvedNarration.TryGetValue(proposal, out var narration)
                && narration.Id != stop.NarrationRevisionId ? narration.RevisionNumber : null;
        var unusable = poiStatus.Proposals
            .Where(p => p.RetiredAt is not null || p.DiscardedAt is not null).Select(p => p.Id).ToHashSet();
        var retiredPoiNames = stops.Where(s => proposalByStop.TryGetValue(s.Id, out var id) && unusable.Contains(id))
            .OrderBy(s => s.StopOrder).Select(s => s.Name).ToArray();
        var narrationNotApproved = stops.Any(s => s.NarrationRevisionId is null);
        var deactivatedBy = route.IsOpenForNewTours ? null : await repo.FindLastRouteDeactivationAsync(route.Id, ct);
        var submissions = await repo.GetSubmissionsAsync(revision.Id, ct);
        var targetNavigation = RouteNavigationConfigurationFactory.FromRevision(revision, stops);
        var routeRuns = await repo.GetTestRunsForRouteAsync(route.Id, ct);
        var pathRuns = RouteVerification.RunsOnPath(routeRuns, targetNavigation);
        var runs = history ? routeRuns : pathRuns.Select(run => run.Record).ToArray();
        // ADR-0065: a voting route's result also depends on which legs its PASS runs drove. ADR-0098: a POI that moved since
        // the revision was saved takes its PASS away.
        var applied = RouteVerification.WithPoiChanges(RouteVerification.Evaluate(revision, stops, pathRuns), poiStatus.AnyMoved);
        // ADR-0102: a returned revision reads RETURNED whatever its runs say; it takes no test run and no Tour.
        var returns = (await repo.ListReturnsAsync(route.Id, ct)).ToDictionary(item => item.RouteRevisionId);
        var returned = returns.GetValueOrDefault(revision.Id);
        var status = returned is null ? applied.Status : RouteRevisionReturns.Returned;
        var (blockedBy, blockedMore) = RouteDeletion.Blockers(await repo.ListRouteTourNamesAsync(route.Id, ct));
        int? expected = schedule is null ? null
            : Tours.TourSchedule.EstimatedDurationSeconds(revision, stops, schedule.EstimatedSpeedMetersPerSecond);
        var duration = "INCOMPLETE_CONTENT_AUDIO_DATA";
        var dwell = stops.Sum(s => s.DwellSeconds);
        var dtoRuns = new List<RouteTestRunView>(runs.Count);
        var names = new Dictionary<Guid, string?>();
        async Task<string?> NameAsync(Guid userId)
        {
            if (!names.TryGetValue(userId, out var name)) names[userId] = name = (await repo.FindUserAsync(userId, ct))?.FullName;
            return name;
        }
        foreach (var r in runs)
            dtoRuns.Add(new RouteTestRunView(r.Id, r.RouteRevisionId, r.MapVersionId,
                Convert.ToHexString(r.MapPackageSha256).ToLowerInvariant(),
                await repo.GetRobotCodeAsync(r.RobotId, ct) ?? "", r.CheckedByUserId,
                r.ParticipatingStaffUserId, r.ResultCode, r.AllStopsReached, r.SafelyStopped, r.LocalizationPassed,
                r.MeasuredDurationSeconds, r.FailureReason, r.EvidenceNote, r.CheckedAt, r.MeasurementBasis,
                await NameAsync(r.CheckedByUserId), await NameAsync(r.ParticipatingStaffUserId),
                RouteVerification.ReadTraversed(r.TraversedStopIdsJson, r.RouteRevision?.RouteRevisionStops ?? []),
                RouteVerification.TraversedStops(r.TraversedStopIdsJson, r.RouteRevision?.RouteRevisionStops ?? []),
                TechnicalEvidence.TechnicalEvidencePhotos.Read(r.EvidencePhotoUrlsJson)));
        var revisionRecords = await repo.GetRevisionsAsync(route.Id, submittedOnly: false, ct);
        // Cross-save application (ADR-0023 addendum): every submitted save with this path shares the result recorded on any of them.
        var scheduledTours = await repo.ListScheduledToursAsync(route.Id, ct);
        var shared = new List<RouteSharedResultRevisionView>();
        var summaries = new List<RouteRevisionSummaryView>();
        foreach (var historical in revisionRecords.OrderBy(r => r.RevisionNumber))
        {
            var isSummary = history || historical.Id == revision.Id;
            var isSibling = historical.Id != revision.Id && (await repo.GetSubmissionsAsync(historical.Id, ct)).Count > 0;
            if (!isSummary && !isSibling) continue;
            var historicalStops = await repo.GetStopsAsync(historical.Id, ct);
            var historicalNavigation = RouteNavigationConfigurationFactory.FromRevision(historical, historicalStops);
            if (isSibling && RouteNavigationConfigurationFactory.SameNavigation(historicalNavigation, targetNavigation))
                shared.Add(new RouteSharedResultRevisionView(historical.Id, historical.RevisionNumber, historical.CreatedAt,
                    scheduledTours.Where(tour => tour.RouteRevisionId == historical.Id).ToArray()));
            if (!isSummary) continue;
            var historicalResult = RouteVerification.Evaluate(historical, historicalStops,
                RouteVerification.RunsOnPath(routeRuns, historicalNavigation));
            summaries.Add(new RouteRevisionSummaryView(historical.Id, historical.RevisionNumber, historical.MapVersionId,
                Convert.ToHexString(historical.MapPackageSha256).ToLowerInvariant(),
                Convert.ToHexString(historical.NavigationFingerprint).ToLowerInvariant(),
                (await repo.GetSubmissionsAsync(historical.Id, ct)).Count > 0,
                returns.ContainsKey(historical.Id) ? RouteRevisionReturns.Returned : historicalResult.Status, historicalResult.Effective?.Id,
                historical.CreatedAt, historical.ViewerChoosesNextStop, historicalResult.LegCoverage));
        }
        return new RouteRevisionView(route.Id, revision.Id, revision.RevisionNumber, revision.Name, revision.Description,
            map.Id, map.MapKey, Convert.ToHexString(map.PackageSha256).ToLowerInvariant(), revision.StartX, revision.StartY,
            revision.StartYaw, revision.EndMode, revision.EndX, revision.EndY, revision.EndYaw,
            Convert.ToHexString(revision.NavigationFingerprint).ToLowerInvariant(), submissions.Count > 0,
            status, applied.Effective?.Id, duration, dwell,
            stops.Select(s => new RouteRevisionStopView(s.Id, s.PoiProposalRevisionId, s.SourcePoiVerificationRecordId,
                s.StopOrder, s.DwellSeconds, Route.ReadHeadSteps(s.HeadStepsJson), s.Name, s.X, s.Y, s.Yaw,
                s.CameraPreset, s.NarrationText, s.FallbackVideoUrl,
                proposalByStop.TryGetValue(s.Id, out var proposalId) ? proposalId : null, NewerNarration(s))).ToArray(), dtoRuns, summaries, eligibilityIssues,
            route.IsOpenForNewTours, LegacyRouteRevision.For(route), schedule is null ? Tours.RouteScheduleFit.Unknown
                : Tours.TourSchedule.ScheduleFit(schedule, expected), expected, retiredPoiNames, shared,
            scheduledTours.Where(tour => tour.RouteRevisionId == revision.Id).ToArray(),
            revision.ViewerChoosesNextStop, applied.LegCoverage,
            NarrationNotApproved: narrationNotApproved, DeactivatedBy: deactivatedBy,
            MapAreaName: map.AreaKeyNavigation?.DisplayName, MapVersionNumber: map.VersionNumber,
            ReturnReason: returned?.ReturnReason,
            ReturnedBy: returned is null ? null : new ActorStamp(returned.ReturnedByUserId,
                returned.ReturnedByUser?.FullName ?? "", returned.ReturnedAt),
            CanDelete: blockedBy.Count == 0, DeleteBlockedBy: blockedBy, DeleteBlockedMore: blockedMore);
    }
}
