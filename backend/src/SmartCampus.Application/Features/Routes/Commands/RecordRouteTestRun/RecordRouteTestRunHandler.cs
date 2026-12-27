using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Commands.RecordRouteTestRun;

public sealed class RecordRouteTestRunHandler(IRouteRevisionRepository repo, TourScheduleSettings schedule,
    CloudinarySettings cloudinary, TimeProvider clock)
    : IRequestHandler<RecordRouteTestRunCommand, RouteRevisionView>
{
    public async Task<RouteRevisionView> Handle(RecordRouteTestRunCommand c, CancellationToken ct)
    {
        var q = c.Request; var result = q.ResultCode.Trim().ToUpperInvariant();
        var photos = TechnicalEvidencePhotos.Normalize(q.EvidencePhotoUrls, cloudinary, c.ActorUserId);
        // The driven order (ADR-0065) and the photos (ADR-0078) join the hash only when sent, so a request without them
        // hashes as it did before.
        var hash = (q.TraversedStopIds is null, photos.Count == 0) switch
        {
            (true, true) => SaveRouteRevisionHandler.Hash(new { c.RouteId, c.RevisionId, q.RobotCode, q.ParticipatingStaffUserId,
                Result = result, q.AllStopsReached, q.SafelyStopped, q.LocalizationPassed,
                q.FailureReason, q.EvidenceNote }),
            (false, true) => SaveRouteRevisionHandler.Hash(new { c.RouteId, c.RevisionId, q.RobotCode, q.ParticipatingStaffUserId,
                Result = result, q.AllStopsReached, q.SafelyStopped, q.LocalizationPassed,
                q.FailureReason, q.EvidenceNote, q.TraversedStopIds }),
            _ => SaveRouteRevisionHandler.Hash(new { c.RouteId, c.RevisionId, q.RobotCode, q.ParticipatingStaffUserId,
                Result = result, q.AllStopsReached, q.SafelyStopped, q.LocalizationPassed,
                q.FailureReason, q.EvidenceNote, q.TraversedStopIds, EvidencePhotoUrls = photos }),
        };
        await repo.LockRequestAsync(c.ActorUserId, q.RequestId, "test", ct);
        var prior = await repo.FindTestRequestAsync(c.ActorUserId, q.RequestId, ct);
        if (prior is not null)
        {
            SaveRouteRevisionHandler.EnsureHash(prior.RequestHash, hash);
            return await RouteRevisionMapper.Load(repo, c.RouteId, c.RevisionId, true, ct, schedule);
        }
        var route = await repo.LockRouteAsync(c.RouteId, ct) ?? throw new NotFoundException("Versioned route", c.RouteId);
        var revision = await repo.FindRevisionAsync(c.RevisionId, ct) ?? throw new NotFoundException("Route revision", c.RevisionId);
        if (revision.RouteId != route.Id || await repo.GetSubmissionsAsync(revision.Id, ct) is not { Count: > 0 })
            throw new ConflictException("Only a submitted route revision can be tested.", "ROUTE_NOT_SUBMITTED");
        await SubmitRouteRevisionHandler.EnsurePoisStillPass(repo, revision.Id, ct);
        var stops = await repo.GetStopsAsync(revision.Id, ct);
        var traversed = revision.ViewerChoosesNextStop ? RequireTraversedOrder(stops, q.TraversedStopIds) : null;
        // Nobody types a duration any more: the run stores the estimate the schedule uses, until the column is dropped.
        var estimated = TourSchedule.EstimatedDurationSeconds(revision, stops, schedule.EstimatedSpeedMetersPerSecond);
        var staff = await repo.FindUserAsync(q.ParticipatingStaffUserId, ct);
        if (staff is null || !staff.IsActive ||
            !ApplicationRoles.TryResolve(staff.UserRoles.Select(r => r.Role), out var participantRole) ||
            participantRole != ApplicationRoles.Staff)
            throw new ConflictException("The participating operator must be an active Staff account, recorded explicitly.", "STAFF_PARTICIPANT_REQUIRED");
        if (q.ParticipatingStaffUserId == c.ActorUserId) throw new ConflictException("Technical checker and participating Staff must be distinct accounts.", "SEPARATE_TEST_ROLES_REQUIRED");
        var found = await repo.FindPhysicalRobotAsync(q.RobotCode.Trim(), ct) ?? throw new NotFoundException("Physical robot", q.RobotCode.Trim());
        await repo.LockRobotDeploymentStateAsync(found.Id, ct);
        // Read again behind the lock: deactivation or a key reissue may have changed the robot meanwhile.
        var robot = await repo.FindPhysicalRobotAsync(found.RobotCode, ct) ?? throw new NotFoundException("Physical robot", found.RobotCode);
        RobotLifecycleRules.EnsureActive(robot);
        var deployment = await repo.GetLatestDeploymentForRobotAsync(robot.Id, ct);
        var map = await repo.GetMapAsync(revision.MapVersionId, ct) ?? throw new NotFoundException("Map version", revision.MapVersionId);
        // ADR-0066: the shared readiness rule; a key reissue clears the connection confirmation, which it checks too.
        if (RobotMapReadiness.EvaluateForRoute(robot, deployment, map, revision) is { IsReady: false } readiness)
            throw new ConflictException(readiness.Message!, readiness.Code!);
        // The shared writer (ADR-0098): the robot run's PASS goes through the same code.
        var recorded = await RouteTestRunRecorder.RecordAsync(repo, new RouteTestRunRecorder.Input(route.Id, revision, stops, map, deployment!,
            robot, c.ActorUserId, q.ParticipatingStaffUserId, result, q.AllStopsReached, q.SafelyStopped, q.LocalizationPassed, estimated,
            q.FailureReason, q.EvidenceNote, q.RequestId, hash, traversed, TechnicalEvidencePhotos.Write(photos), null,
            new { revision.RevisionNumber, map.Id, robot.RobotCode, q.ParticipatingStaffUserId, EstimatedDurationSeconds = estimated,
                EvidencePhotoCount = photos.Count }), clock.GetUtcNow(), ct);
        var run = recorded.Run;
        var routeRuns = recorded.RouteRunsBefore;
        var targetNavigation = recorded.Path;
        var view = await RouteRevisionMapper.Load(repo, route.Id, revision.Id, true, ct, schedule);
        var testView = new RouteTestRunView(run.Id, run.RouteRevisionId, run.MapVersionId,
            Convert.ToHexString(run.MapPackageSha256).ToLowerInvariant(), robot.RobotCode, run.CheckedByUserId,
            run.ParticipatingStaffUserId, run.ResultCode, run.AllStopsReached, run.SafelyStopped,
            run.LocalizationPassed, run.MeasuredDurationSeconds, run.FailureReason, run.EvidenceNote, run.CheckedAt, run.MeasurementBasis,
            (await repo.FindUserAsync(c.ActorUserId, ct))?.FullName, staff.FullName, traversed,
            RouteVerification.TraversedStops(run.TraversedStopIdsJson, stops), photos);
        // The new run is not committed yet, so the loaded view still describes the previous one.
        var applied = RouteVerification.Evaluate(revision, stops,
            [.. RouteVerification.RunsOnPath(routeRuns, targetNavigation), new RouteVerification.Run(run, stops)]);
        return view with { VerificationStatus = applied.Status, EffectiveTestRunId = applied.Effective?.Id, TestRuns = [.. view.TestRuns, testView],
            ScheduleFit = TourSchedule.ScheduleFit(schedule, estimated), ExpectedDurationSeconds = estimated,
            LegCoverage = applied.LegCoverage };
    }

    public const string TraversedOrderInvalidCode = "ROUTE_TEST_ORDER_INVALID";

    /// <summary>
    /// ADR-0065: on a voting route the run names the revision's stops in the order driven, starting with the first POI
    /// and naming every POI once; the legs it drove count towards the route's coverage.
    /// </summary>
    internal static IReadOnlyList<Guid> RequireTraversedOrder(IReadOnlyList<RouteRevisionStop> stops, IReadOnlyList<Guid>? stopIds)
    {
        var orderById = stops.ToDictionary(stop => stop.Id, stop => stop.StopOrder);
        var order = stopIds?.Select(id => orderById.TryGetValue(id, out var stopOrder) ? stopOrder : 0).ToArray();
        if (RouteLegCoverage.OrderProblem(stops.Count, order) is { } problem)
            throw new ConflictException(problem, TraversedOrderInvalidCode);
        return stopIds!.ToArray();
    }
}
