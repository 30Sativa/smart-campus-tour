using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Application.Features.Tours.Cancellation;
using SmartCampus.Application.Features.Tours.Commands.ContinueTourAfterRestart;
using SmartCampus.Application.Features.Tours.Commands.SkipTourStop;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Narration;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Application.Features.Tours.VideoMode;
using SmartCampus.Application.Features.Tours.Voting;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.GetTour;

public sealed class GetTourQueryHandler(
    ITourManagementRepository repository,
    IRobotCommandRepository robotCommands,
    IRouteManagementRepository routes,
    IRouteRevisionRepository revisions,
    IRegistrationRepository registrations,
    IMapVersionRepository maps,
    RouteRuleSettings routeRules,
    TourStartPreflight preflight,
    TourScheduleSettings settings,
    ITourAutoAdvanceStore autoAdvance,
    FleetCommandSettings fleet,
    TimeProvider clock,
    ITourVoteRepository votes,
    IStudentTourViewReader tourView,
    INarrationSpeech speech,
    NarrationTimingSettings? timing = null) : IRequestHandler<GetTourQuery, TourDetails>
{
    public async Task<TourDetails> Handle(GetTourQuery query, CancellationToken ct)
    {
        if (query.Viewer is { } actor) await repository.RecordOperatorContactAsync(query.Id, actor, clock.GetUtcNow(), ct);
        await using var snapshot = await repository.BeginReadAsync(query.Id, ct);
        var tour = await repository.FindAsync(query.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        var lastSeen = tour.State == TourRuntime.Running ? await repository.GetOperatorLastSeenAsync(tour.Id, ct) : null;
        var disconnected = lastSeen is not null && TourOperatorPresencePolicy.CanEndAsBackup(lastSeen, tour.StartedAt, clock.GetUtcNow(), settings.OperatorDisconnectEndEarlyMinutes)
            ? lastSeen : null;
        var endedEarly = await repository.GetEndedEarlyAsync(tour.Id, ct);
        var video = tour.State == TourRuntime.Running ? await repository.GetVideoModeAsync(tour.Id, ct) : null;
        var narration = tour.State == TourRuntime.Running && tour.CurrentStep == TourRuntime.Observing
            ? TourNarrationNow.For(await tourView.LoadAsync(tour.Id, ct), speech.Enabled, timing ?? new NarrationTimingSettings(), clock.GetUtcNow())
            : null;
        var marks = TourFallbackVideoMarks.For(await repository.GetFallbackVideoMarksAsync(tour.Id, ct), tour.FallbackVideoUrl);
        var summary = TourAutoCancel.WithDeadlines(
            await repository.GetSummaryAsync(query.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour."), fleet.StartLateLimit);
        var usage = await repository.GetUsageAsync(query.Id, ct);

        // The same checks Mark READY runs, without its locks; the write rechecks them all.
        var blockers = await TourReadiness.EvaluateAsync(tour, usage, repository, registrations, revisions, maps, routeRules, clock, lockTarget: false, ct);
        var permissions = TourPreparation.Permissions(tour, usage) with
        {
            CanMarkReady = blockers.Count == 0,
            CanReopen = tour.CanReopenBeforeStart,
            ReadyBlockers = blockers,
            MaxCapacity = settings.MaxCapacity
        };
        var currentCommand = tour.CurrentLegId is { } legId
            ? await robotCommands.FindLegGoToAsync(legId, ct)
            : null;
        var cancelRequested = currentCommand is { Kind: RobotCommandKinds.GoTo, IsOpen: true }
            && await robotCommands.HasOpenCancelOfAsync(currentCommand.Id, ct);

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
            EndEarly(tour, query.Viewer, lastSeen),
            await RetryAsync(tour, query.Viewer, currentCommand, context, ct),
            Reconcile(tour, query.Viewer, currentCommand),
            await StartAsync(tour, query.Viewer, ct, holdAtStart: true),
            Pause(tour, query.Viewer, currentCommand, cancelRequested),
            await SkipAsync(tour, query.Viewer, currentCommand, context, ct),
            ContinueAfterRestart(tour, query.Viewer, currentCommand));

        var (readyBy, reopenedBy) = Stamps(await repository.ListLifecycleStampsAsync(tour.Id, ct));
        if (tour.RouteRevisionId is { } revisionId)
        {
            var revision = await RouteRevisionMapper.Load(revisions, tour.RouteId, revisionId, false, ct, settings);
            var target = await repository.GetTargetAsync(tour.Id, ct);
            var (ballot, leading, next, progress, retry) = await VotingAsync(tour, currentCommand, ct);
            var viewers = ballot is null ? null : await repository.GetViewerPresenceAsync(tour.Id, clock.GetUtcNow(), ct);
            return new(summary, null, null, tour.FallbackVideoUrl, tour.StartedAt, tour.EndedAt, tour.EndReason,
                usage, permissions, revision, target.Operator, target.Reservation, execution, actions, ballot, leading, next, progress, retry,
                viewers, lastSeen, disconnected, settings.OperatorDisconnectEndEarlyMinutes, endedEarly, video, marks, readyBy, reopenedBy, narration);
        }

        var route = await ReadRouteAsync(tour.RouteId, ct);
        var active = tour.ActiveRouteId == tour.RouteId ? route : await ReadRouteAsync(tour.ActiveRouteId, ct);
        return new(summary, route, active, tour.FallbackVideoUrl, tour.StartedAt, tour.EndedAt, tour.EndReason,
            usage, permissions, null, null, null, execution, actions, OperatorLastSeenAt: lastSeen,
            OperatorDisconnectedSince: disconnected, OperatorDisconnectEndEarlyMinutes: settings.OperatorDisconnectEndEarlyMinutes,
            EndedEarlyByBackupStaff: endedEarly, Video: video, FallbackVideoMarks: marks, ReadyBy: readyBy, LastReopenedBy: reopenedBy, Narration: narration);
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

    /// <summary>
    /// ADR-0065: the ballot of the current POI and the POI it leads with, on a voting route; and, while Next is possible from
    /// the start or a POI, where it would go, for the button label; on a voting route with a stopped leg, where Retry would
    /// go (ADR-0065 rule 8). Reads only.
    /// </summary>
    private async Task<(TourBallotView? Ballot, Guid? Leading, TourNextTargetView? Next, IReadOnlyList<TourStopProgressView>? Progress,
        TourNextTargetView? Retry)> VotingAsync(Tour tour, RobotCommand? currentCommand, CancellationToken ct)
    {
        if (tour.StartedAt is null || await revisions.FindRevisionAsync(tour.RouteRevisionId!.Value, ct) is not { } revision)
            return (null, null, null, null, null);
        var stops = await revisions.GetStopsAsync(revision.Id, ct);
        var now = clock.GetUtcNow();
        var state = revision.ViewerChoosesNextStop ? await TourVoting.LoadAsync(votes, tour, revision, stops, ct) : null;
        var progress = state is null ? null : TourVoting.StopProgress(state, now);
        if (tour.State != TourRuntime.Running || tour.CurrentStep is not (TourRuntime.Observing or TourRuntime.Initializing))
            return (null, null, null, progress, await RetryTargetAsync(tour, revision, stops, currentCommand, ct));
        var (target, blocked, _) = await TourVoting.PreviewNextAsync(votes, tour, revision, stops, ct);
        var next = blocked ? null : View(target);
        return state is null ? (null, null, next, null, null)
            : (TourVoting.Ballot(state, now, null), TourVoting.LeadingStopId(state, now), next, progress, null);
    }

    /// <summary>Where Retry would go on a voting route whose current leg has stopped; null otherwise or when only locked POIs remain.</summary>
    private async Task<TourNextTargetView?> RetryTargetAsync(Tour tour, RouteRevision revision, IReadOnlyList<RouteRevisionStop> stops,
        RobotCommand? currentCommand, CancellationToken ct)
    {
        if (!revision.ViewerChoosesNextStop || !tour.CanRetryLeg(currentCommand))
            return null;
        var (target, blocked) = await TourVoting.RetryAsync(null, votes, tour, revision, stops, null, clock.GetUtcNow(), ct);
        return blocked ? null : View(target);
    }

    private static TourNextTargetView View(TourLegTarget? target) =>
        target?.Stop is { } stop ? new TourNextTargetView("POI", stop.Id, stop.Name) : new TourNextTargetView("END", null, null);

    private async Task<TourActionAvailability> StartAsync(Tour tour, Guid? viewer, CancellationToken ct, bool holdAtStart = false)
    {
        if (tour.State != "READY" || viewer is null)
            return Refused("Chỉ Start được Tour READY.", "tourReady");
        var checks = await preflight.EvaluateAsync(tour, viewer, null, includeConfirmation: false, lockTarget: false, ct, holdAtStart);
        return checks.CanStart ? new(true, null, []) : new(false, "Chưa đủ điều kiện mở Tour.", checks.BlockedBy);
    }

    private async Task<TourActionAvailability> NextAsync(Tour tour, Guid? viewer, MovementContextCache context, CancellationToken ct)
    {
        if (!tour.CanAdvance)
            return Refused("Chỉ đi tiếp khi Tour đang chạy bình thường và đang quan sát tại POI.", "TOUR_STATE_INVALID");
        if (tour.OperatorUserId != viewer)
            return Refused("Chỉ người vận hành được giao cho Tour mới đi tiếp được.", "callerIsOperator");
        if (await robotCommands.HasOpenAsync(tour.AssignedRobotId!.Value, ct))
            return Refused("Robot còn lệnh đang mở.", "noUnresolvedCommand");

        var (revision, robot, map, stops) = await context.LoadAsync(ct);
        if (revision is null || robot is null || map is null)
            return Refused("Không đọc được tuyến hoặc robot của Tour.", "TOUR_STATE_INVALID");
        var (target, blocked, _) = await TourVoting.PreviewNextAsync(votes, tour, revision, stops!, ct);
        if (blocked)
            return Refused("Mọi điểm tham quan còn lại đều đang bị khóa.", TourVoteCodes.AllRemainingLocked);
        // Ending at the last POI creates no command, so no movement check applies.
        if (target is null)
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

    private async Task<TourActionAvailability> SkipAsync(
        Tour tour, Guid? viewer, RobotCommand? previous, MovementContextCache context, CancellationToken ct)
    {
        if (!tour.CanSkipStop(previous))
            return Refused("Chỉ bỏ qua điểm dừng khi robot đang đứng yên.", "TOUR_STATE_INVALID");
        if (tour.OperatorUserId != viewer)
            return Refused("Chỉ người vận hành được giao cho Tour mới bỏ qua điểm dừng được.", "callerIsOperator");

        var (revision, robot, map, stops) = await context.LoadAsync(ct);
        if (revision is null || robot is null || map is null)
            return Refused("Không đọc được tuyến hoặc robot của Tour.", "TOUR_STATE_INVALID");

        if (revision.ViewerChoosesNextStop)
        {
            try { SkipTourStopCommandHandler.VotingSkips(await TourVoting.LoadAsync(votes, tour, revision, stops!, ct)); }
            catch (ConflictException refused) { return Refused(refused.Message, refused.Code!); }
            if (revision.EndMode != "POSE") return new(true, null, []);
        }
        else if (TourLegDispatch.SkippedStop(tour, revision, stops!) is not { } skipped)
            return Refused("Không còn điểm dừng nào phía trước để bỏ qua.", "NOTHING_TO_SKIP");
        else if (TourLegDispatch.After(skipped.StopOrder, revision, stops!) is null)
            return new(true, null, []);

        return await EvaluateMovementAsync(context, robot, map, ct);
    }

    private TourActionAvailability EndEarly(Tour tour, Guid? viewer, DateTimeOffset? lastSeen) =>
        tour.State != TourRuntime.Running ? Refused("Chỉ kết thúc sớm được Tour đang chạy.", "TOUR_STATE_INVALID")
        : viewer is null ? Refused("Chỉ nhân viên vận hành được kết thúc sớm Tour.", "callerIsStaff")
        : tour.OperatorUserId != viewer && !TourOperatorPresencePolicy.CanEndAsBackup(lastSeen, tour.StartedAt, clock.GetUtcNow(), settings.OperatorDisconnectEndEarlyMinutes)
            ? Refused("Người vận hành vẫn đang kết nối.", TourOperatorPresencePolicy.StillConnected)
        : new(true, null, []);

    private async Task<TourActionAvailability> RetryAsync(
        Tour tour, Guid? viewer, RobotCommand? previous, MovementContextCache context, CancellationToken ct)
    {
        if (!tour.CanRetryLeg(previous))
            return Refused("Chỉ thử lại được chặng đã kết thúc thật sự với FAILED, bị từ chối, hoặc hết hạn khi robot chưa nhận.", "TOUR_RETRY_NOT_ALLOWED");
        if (tour.OperatorUserId != viewer)
            return Refused("Chỉ người vận hành được giao cho Tour mới thử lại chặng được.", "callerIsOperator");

        var (revision, robot, map, stops) = await context.LoadAsync(ct);
        if (revision is null || robot is null || map is null)
            return Refused("Không đọc được tuyến hoặc robot của Tour.", "TOUR_STATE_INVALID");
        if (revision.ViewerChoosesNextStop &&
            (await TourVoting.RetryAsync(null, votes, tour, revision, stops!, null, clock.GetUtcNow(), ct)).Blocked)
            return Refused("Mọi điểm tham quan còn lại đều đang bị khóa.", TourVoteCodes.AllRemainingLocked);

        return await EvaluateMovementAsync(context, robot, map, ct);
    }

    /// <summary>ADR-0087: no command and no movement, so no movement check; Next, Skip or the departure check them afterwards.</summary>
    private static TourActionAvailability ContinueAfterRestart(Tour tour, Guid? viewer, RobotCommand? current) =>
        !tour.CanContinueAfterRestart(current)
            ? Refused(ContinueTourAfterRestartCommandHandler.NotAllowedMessage, ContinueTourAfterRestartCommandHandler.NotAllowedCode)
        : tour.OperatorUserId != viewer ? Refused("Chỉ người vận hành được giao cho Tour mới tiếp tục Tour được.", "callerIsOperator")
        : new(true, null, []);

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
