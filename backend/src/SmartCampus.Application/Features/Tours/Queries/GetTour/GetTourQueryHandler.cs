using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.GetTour;

public sealed class GetTourQueryHandler(
    ITourManagementRepository repository,
    IRouteManagementRepository routes,
    IRouteRevisionRepository revisions,
    IRegistrationRepository registrations,
    IMapVersionRepository maps,
    TourStartPreflight preflight,
    TourScheduleSettings settings,
    ITourAutoAdvanceStore autoAdvance,
    TimeProvider clock) : IRequestHandler<GetTourQuery, TourDetails>
{
    public async Task<TourDetails> Handle(GetTourQuery query, CancellationToken ct)
    {
        await using var snapshot = await repository.BeginReadAsync(query.Id, ct);
        var tour = await repository.FindAsync(query.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        var summary = await repository.GetSummaryAsync(query.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        var usage = await repository.GetUsageAsync(query.Id, ct);

        // The same checks Mark READY runs, without its locks; the write rechecks them all.
        var blockers = await TourReadiness.EvaluateAsync(tour, usage, repository, registrations, revisions, maps, clock, lockTarget: false, ct);
        var permissions = TourPreparation.Permissions(tour, usage) with
        {
            CanMarkReady = blockers.Count == 0,
            CanReopen = tour.CanReopenBeforeStart,
            ReadyBlockers = blockers,
            MaxCapacity = settings.MaxCapacity
        };

        var currentCommand = tour.CurrentLegId is { } legId
            ? await repository.FindLegCommandAsync(legId, ct)
            : null;
        var cancelRequested = currentCommand is { Kind: RobotCommandKinds.GoTo, IsOpen: true }
            && await repository.HasOpenCancelAsync(currentCommand.Id, ct);

        var execution = new TourExecutionView(
            tour.State, tour.OperationalStatus, tour.AssistanceReason, tour.CurrentStep,
            tour.CurrentLegId, tour.CurrentLegKind, tour.CurrentRevisionStopId, tour.LastArrivedRevisionStopId,
            tour.DwellDeadlineAt,
            currentCommand is null ? null : new(currentCommand.Id, currentCommand.Kind, currentCommand.State, currentCommand.Outcome, currentCommand.ReasonCode, cancelRequested),
            new(autoAdvance.IsEnabled(tour.Id), autoAdvance.BlockedReason(tour.Id, tour.CurrentStopVisitId)));

        var context = new MovementContextCache(tour, revisions, preflight);
        var actions = new TourAllowedActions(
            await StartAsync(tour, query.Viewer, ct),
            await NextAsync(tour, query.Viewer, context, ct),
            EndEarly(tour, query.Viewer),
            await RetryAsync(tour, query.Viewer, currentCommand, context, ct),
            Reconcile(tour, query.Viewer, currentCommand),
            await StartAsync(tour, query.Viewer, ct, holdAtStart: true),
            Pause(tour, query.Viewer, currentCommand, cancelRequested),
            await SkipAsync(tour, query.Viewer, currentCommand, context, ct));

        var (readyBy, reopenedBy) = Stamps(await repository.ListLifecycleStampsAsync(tour.Id, ct));
        if (tour.RouteRevisionId is { } revisionId)
        {
            var revision = await RouteRevisionMapper.Load(revisions, tour.RouteId, revisionId, false, ct);
            var target = await repository.GetTargetAsync(tour.Id, ct);
            return new(summary, null, null, tour.FallbackVideoUrl, tour.StartedAt, tour.EndedAt, tour.EndReason,
                usage, permissions, revision, target.Operator, target.Reservation, execution, actions, readyBy, reopenedBy);
        }

        var route = await ReadRouteAsync(tour.RouteId, ct);
        var active = tour.ActiveRouteId == tour.RouteId ? route : await ReadRouteAsync(tour.ActiveRouteId, ct);
        return new(summary, route, active, tour.FallbackVideoUrl, tour.StartedAt, tour.EndedAt, tour.EndReason,
            usage, permissions, null, null, null, execution, actions, readyBy, reopenedBy);
    }

    /// <summary>
    /// The READY that still stands (the newest one, unless a reopen came after it) and the newest reopen. Any Staff may
    /// mark READY or reopen; only the assigned Operator starts, so the Operator sees who prepared the Tour.
    /// </summary>
    internal static (ActorStamp? ReadyBy, ActorStamp? LastReopenedBy) Stamps(IReadOnlyList<TourLifecycleStamp> events)
    {
        var lastReady = -1;
        var lastReopen = -1;
        for (var index = 0; index < events.Count; index++)
            if (events[index].EventType == TourLifecycleEvents.Ready) lastReady = index; else lastReopen = index;
        return (lastReady > lastReopen ? events[lastReady].Actor : null, lastReopen >= 0 ? events[lastReopen].Actor : null);
    }

    private async Task<TourActionAvailability> StartAsync(Tour tour, Guid? viewer, CancellationToken ct, bool holdAtStart = false)
    {
        if (tour.State != "READY" || viewer is null)
            return Refused("Chỉ Start được Tour READY.", "tourReady");
        var checks = await preflight.EvaluateAsync(tour, viewer, null, includeConfirmation: false, lockTarget: false, ct, holdAtStart);
        return checks.CanStart ? new(true, null, []) : new(false, "Chưa đạt điều kiện Start.", checks.BlockedBy);
    }

    private async Task<TourActionAvailability> NextAsync(Tour tour, Guid? viewer, MovementContextCache context, CancellationToken ct)
    {
        if (!tour.CanAdvance)
            return Refused("Chỉ đi tiếp khi Tour đang chạy bình thường và đang quan sát tại POI.", "TOUR_STATE_INVALID");
        if (tour.OperatorUserId != viewer)
            return Refused("Chỉ người vận hành được giao cho Tour mới đi tiếp được.", "callerIsOperator");
        if (await repository.HasOpenCommandAsync(tour.AssignedRobotId!.Value, ct))
            return Refused("Robot còn lệnh đang mở.", "noUnresolvedCommand");

        var (revision, robot, map, stops) = await context.LoadAsync(ct);
        if (revision is null || robot is null || map is null)
            return Refused("Không đọc được tuyến hoặc robot của Tour.", "TOUR_STATE_INVALID");

        // Ending at the last POI creates no command, so no movement check applies.
        if (TourLegDispatch.NextTarget(tour, revision, stops!) is null)
            return new(true, null, []);

        return await EvaluateMovementAsync(context, robot, map, ct);
    }

    private static TourActionAvailability Pause(Tour tour, Guid? viewer, RobotCommand? goTo, bool cancelRequested)
    {
        if (!tour.IsOnALeg) return Refused("Chỉ tạm dừng được khi robot đang đi một chặng.", "TOUR_STATE_INVALID");
        if (tour.OperatorUserId != viewer) return Refused("Chỉ người vận hành được giao cho Tour mới tạm dừng được.", "callerIsOperator");
        if (goTo is not { IsOpen: true } || goTo.State == RobotCommandStates.Unknown)
            return Refused("Chặng hiện tại không có lệnh di chuyển để dừng.", "COMMAND_STATE_INVALID");
        return cancelRequested
            ? Refused("Đã yêu cầu dừng; chờ robot báo đã dừng.", "TOUR_PAUSE_PENDING")
            : new(true, null, []);
    }

    private static async Task<TourActionAvailability> SkipAsync(
        Tour tour, Guid? viewer, RobotCommand? previous, MovementContextCache context, CancellationToken ct)
    {
        if (!tour.CanSkipStop(previous))
            return Refused("Chỉ bỏ qua điểm dừng khi robot đang đứng yên.", "TOUR_STATE_INVALID");
        if (tour.OperatorUserId != viewer)
            return Refused("Chỉ người vận hành được giao cho Tour mới bỏ qua điểm dừng được.", "callerIsOperator");

        var (revision, robot, map, stops) = await context.LoadAsync(ct);
        if (revision is null || robot is null || map is null)
            return Refused("Không đọc được tuyến hoặc robot của Tour.", "TOUR_STATE_INVALID");

        if (TourLegDispatch.SkippedStop(tour, revision, stops!) is not { } skipped)
            return Refused("Không còn điểm dừng nào phía trước để bỏ qua.", "NOTHING_TO_SKIP");
        if (TourLegDispatch.After(skipped.StopOrder, revision, stops!) is null)
            return new(true, null, []);

        return await EvaluateMovementAsync(context, robot, map, ct);
    }

    private static TourActionAvailability EndEarly(Tour tour, Guid? viewer) =>
        tour.State != TourRuntime.Running ? Refused("Chỉ kết thúc sớm được Tour đang chạy.", "TOUR_STATE_INVALID")
        : tour.OperatorUserId != viewer ? Refused("Chỉ người vận hành được giao cho Tour mới kết thúc sớm được.", "callerIsOperator")
        : new(true, null, []);

    private static async Task<TourActionAvailability> RetryAsync(
        Tour tour, Guid? viewer, RobotCommand? previous, MovementContextCache context, CancellationToken ct)
    {
        if (!tour.CanRetryLeg(previous))
            return Refused("Chỉ thử lại được chặng đã kết thúc thật sự với FAILED, bị từ chối, hoặc hết hạn khi robot chưa nhận.", "TOUR_RETRY_NOT_ALLOWED");
        if (tour.OperatorUserId != viewer)
            return Refused("Chỉ người vận hành được giao cho Tour mới thử lại chặng được.", "callerIsOperator");

        var (_, robot, map, _) = await context.LoadAsync(ct);
        if (robot is null || map is null)
            return Refused("Không đọc được tuyến hoặc robot của Tour.", "TOUR_STATE_INVALID");

        return await EvaluateMovementAsync(context, robot, map, ct);
    }

    private static TourActionAvailability Reconcile(Tour tour, Guid? viewer, RobotCommand? current) =>
        current?.State != RobotCommandStates.Unknown ? Refused("Chặng hiện tại không có lệnh UNKNOWN.", "COMMAND_STATE_INVALID")
        : tour.OperatorUserId != viewer ? Refused("Chỉ người vận hành được giao cho Tour mới đối soát được lệnh.", "callerIsOperator")
        : new(true, null, []);

    private static async Task<TourActionAvailability> EvaluateMovementAsync(
        MovementContextCache context, Robot robot, MapVersion map, CancellationToken ct)
    {
        var checks = await context.GetMovementChecksAsync(robot, map, ct);
        return checks.CanStart ? new(true, null, []) : new(false, "Chưa đủ điều kiện để robot di chuyển.", checks.BlockedBy);
    }

    private static TourActionAvailability Refused(string reason, string blockedBy) => new(false, reason, [blockedBy]);

    private async Task<RouteDetails> ReadRouteAsync(Guid id, CancellationToken ct)
    {
        var route = await routes.FindAsync(id, false, ct) ?? throw new NotFoundException("Không tìm thấy Route của Tour.");
        return RouteConfiguration.Details(route, await routes.GetUsageAsync(id, ct));
    }

    /// <summary>Caches per-request movement prerequisites so Next/Skip/Retry checks share a single read pass.</summary>
    private sealed class MovementContextCache(Tour tour, IRouteRevisionRepository revisions, TourStartPreflight preflight)
    {
        private bool loaded;
        private RouteRevision? revision;
        private Robot? robot;
        private MapVersion? map;
        private IReadOnlyList<RouteRevisionStop>? stops;
        private TourStartChecks? movementChecks;

        public async Task<(RouteRevision? Revision, Robot? Robot, MapVersion? Map, IReadOnlyList<RouteRevisionStop>? Stops)> LoadAsync(CancellationToken ct)
        {
            if (loaded) return (revision, robot, map, stops);
            loaded = true;
            revision = await revisions.FindRevisionAsync(tour.RouteRevisionId!.Value, ct);
            robot = await TourTarget.FindReservedRobotAsync(revisions, tour.AssignedRobotId!.Value, ct);
            map = revision is null ? null : await revisions.GetMapAsync(revision.MapVersionId, ct);
            stops = revision is null ? null : await revisions.GetStopsAsync(revision.Id, ct);
            return (revision, robot, map, stops);
        }

        public async Task<TourStartChecks> GetMovementChecksAsync(Robot targetRobot, MapVersion targetMap, CancellationToken ct) =>
            movementChecks ??= await preflight.EvaluateMovementAsync(tour, targetRobot, targetMap, ct);
    }
}
