using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// The one writer of a <c>dbo.RouteTestRuns</c> record and its audit: the old manual record (ADR-0023, now 410 Gone over HTTP)
/// and the PASS a route test run by the robot writes when it passes (ADR-0098, VerificationMethod ROBOT_RUN).
/// The caller has checked the revision, the robot readiness and the observations; the CHECKs of the table hold them again.
/// </summary>
internal static class RouteTestRunRecorder
{
    public sealed record Input(
        Guid RouteId,
        RouteRevision Revision,
        IReadOnlyList<RouteRevisionStop> Stops,
        MapVersion Map,
        MapDeploymentCheck Deployment,
        Robot Robot,
        Guid CheckedByUserId,
        Guid ParticipatingStaffUserId,
        string ResultCode,
        bool AllStopsReached,
        bool SafelyStopped,
        bool LocalizationPassed,
        int MeasuredDurationSeconds,
        string? FailureReason,
        string EvidenceNote,
        Guid RequestId,
        byte[] RequestHash,
        IReadOnlyList<Guid>? TraversedStopIds,
        string? EvidencePhotoUrlsJson,
        string? VerificationMethod,
        object AuditData);

    public sealed record Recorded(RouteTestRun Run, IReadOnlyList<RouteTestRun> RouteRunsBefore, RouteNavigationConfiguration Path);

    public static async Task<Recorded> RecordAsync(IRouteRevisionRepository repo, Input input, DateTimeOffset now, CancellationToken ct)
    {
        var revision = input.Revision;
        var routeRuns = await repo.GetTestRunsForRouteAsync(input.RouteId, ct);
        var targetNavigation = RouteNavigationConfigurationFactory.FromRevision(revision, input.Stops);
        var latestForConfiguration = routeRuns.Where(run => run.RouteRevision is not null &&
            RouteNavigationConfigurationFactory.SameNavigation(
                RouteNavigationConfigurationFactory.FromRevision(run.RouteRevision, run.RouteRevision.RouteRevisionStops.ToArray()), targetNavigation))
            .OrderBy(run => run.CheckedAt).ThenBy(run => run.Id).LastOrDefault();
        // The newest run of a path is the applied one, so a run recorded in the same millisecond still comes after it.
        if (latestForConfiguration is not null && latestForConfiguration.CheckedAt >= now)
            now = latestForConfiguration.CheckedAt.AddMilliseconds(1);
        var run = new RouteTestRun { Id = Guid.NewGuid(), RouteRevisionId = revision.Id, NavigationFingerprint = revision.NavigationFingerprint,
            MapVersionId = input.Map.Id, MapDeploymentCheckId = input.Deployment.Id, MapPackageSha256 = input.Map.PackageSha256,
            RobotId = input.Robot.Id, CheckedByUserId = input.CheckedByUserId, ParticipatingStaffUserId = input.ParticipatingStaffUserId,
            ResultCode = input.ResultCode, AllStopsReached = input.AllStopsReached, SafelyStopped = input.SafelyStopped,
            LocalizationPassed = input.LocalizationPassed, MeasuredDurationSeconds = TourSchedule.StoredDurationSeconds(input.MeasuredDurationSeconds),
            FailureReason = string.IsNullOrWhiteSpace(input.FailureReason) ? null : input.FailureReason.Trim(), EvidenceNote = input.EvidenceNote.Trim(),
            RequestId = input.RequestId, RequestHash = input.RequestHash, CheckedAt = now, MeasurementBasis = RouteMeasurementBasis.TotalWithDwell,
            TraversedStopIdsJson = RouteVerification.WriteTraversed(input.TraversedStopIds, input.Stops),
            EvidencePhotoUrlsJson = input.EvidencePhotoUrlsJson, VerificationMethod = input.VerificationMethod };
        repo.Add(run);
        repo.AddAudit(new AuditLog { ActorUserId = input.CheckedByUserId, RobotId = input.Robot.Id,
            Action = input.ResultCode == "PASS" ? "ROUTE_TEST_PASSED" : "ROUTE_TEST_FAILED",
            EntityType = "RouteRevision", EntityId = revision.Id.ToString("D"), ResultCode = input.ResultCode, OccurredAt = now,
            DataJson = JsonSerializer.Serialize(input.AuditData) });
        return new(run, routeRuns, targetNavigation);
    }
}
