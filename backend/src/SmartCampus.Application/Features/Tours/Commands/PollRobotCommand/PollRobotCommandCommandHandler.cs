using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.PollRobotCommand;

/// <summary>
/// Delivers the robot's one current command (ADR-0042 §1, §3). Bound to telemetry: only the stream the backend currently
/// hears gets anything. A new stream never receives what an earlier stream received; that command becomes UNKNOWN.
/// A Cancel goes first and is always delivered; a GoTo needs <c>FleetCommands:Enabled</c>, and a new GoTo also a healthy
/// Tour, a dispatchable robot and a robot still reporting ready. The flag only stops movement: with it off the stream check, the timeouts and Cancel
/// delivery still run, so turning it off never strands a Cancel.
/// </summary>
public sealed class PollRobotCommandCommandHandler(ITourManagementRepository repository, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, IFleetTelemetryStore telemetry, FleetCommandSettings settings, TimeProvider clock,
    MappingSessionLifecycle? mapping = null, IRobotCommandPollTracker? polls = null,
    IPoiCheckRunRepository? poiCheckRuns = null, ITechnicalNavAndPoiCheckNotifier? navNotifier = null,
    RouteRobotTestProgress? routeTests = null)
    : IRequestHandler<PollRobotCommandCommand, RobotCommandPollResult>
{
    public async Task<RobotCommandPollResult> Handle(PollRobotCommandCommand poll, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var robot = await revisions.FindPhysicalRobotAsync(poll.RobotCode, ct);
        // ADR-0092 start gate: the FleetRobot scheme has verified the robot's current key, so this poll proves it online.
        if (robot is not null) polls?.Record(robot.Id, now);

        // ADR-0090: LoadMap commands must be deliverable even before the robot has a valid map or accepted telemetry
        // on the new map (e.g., fresh MiniPC or after map reassignment where Fleet Sync rejects MAP_CONTEXT_MISMATCH),
        // and do not require FleetCommands:Enabled (LoadMap is configuration, not tour movement).
        // ADR-0092: StartMapping/StopMapping are configuration like LoadMap: delivered before the stream check (a robot
        // without a map has no accepted telemetry) and without FleetCommands:Enabled. One open command per robot.
        // Rule A2 (ADR-0099): a RUNNING scan waiting for auto-unload (StartCommandId == null) transitions to StartMapping
        // once the unload closes or after 60 s.
        if (robot is not null && mapping is not null)
        {
            var activeScan = await mapping.FindActiveForRobotAsync(robot.Id, ct);
            if (activeScan is { State: MappingSessionStates.Running, StartCommandId: null })
            {
                await mapping.LockRobotAsync(robot.Id, ct);
                await mapping.EnsureStartAfterUnloadAsync(robot.Id, now, ct);
            }
        }

        if (robot is not null && mapping is not null && await mapping.HasOpenCommandAsync(robot.Id, ct))
        {
            await mapping.LockRobotAsync(robot.Id, ct);
            if (await mapping.LockOpenCommandAsync(robot.Id, ct) is { } mappingCommand)
            {
                if (RobotCommandTimeouts.Decide(mappingCommand, null, now, settings) is not null)
                {
                    await mapping.OnTimeoutAsync(mappingCommand, now, ct);
                    return new(null);
                }
                if (MappingSessionLifecycle.StartLost(mappingCommand, poll.StreamId, now))
                {
                    await mapping.OnStartLostAsync(mappingCommand, now, ct);
                    return new(null);
                }
                if (mappingCommand.State == RobotCommandStates.Pending) mappingCommand.Deliver(poll.StreamId, now);
                else if (mappingCommand.DeliveredStreamId != poll.StreamId) return new(null);
                return new(mappingCommand, await mapping.WireAsync(mappingCommand, ct));
            }
        }

        // ADR-0092 decision 2: no LoadMap reaches a robot that is scanning, EXCEPT the auto-unload LoadMap(null)
        // queued at the start of a rescan waiting for unload (StartCommandId == null, Rule A2).
        if (robot is not null && await repository.FindOpenLoadMapAsync(robot.Id, ct) is { } openLoadProbe &&
            (mapping is null || await mapping.FindActiveForRobotAsync(robot.Id, ct) is not { } activeForLoad ||
             (openLoadProbe.MapVersionId is null && activeForLoad.StartCommandId is null)))
        {
            var loadMap = await repository.LockOpenLoadMapAsync(robot.Id, ct);
            if (loadMap is not null)
            {
                if (RobotCommandTimeouts.Decide(loadMap, null, now, settings) is { } loadTimeout)
                {
                    if (loadTimeout.State == RobotCommandStates.Expired)
                        loadMap.Expire(now, loadTimeout.Reason);
                    else
                        loadMap.Finish(RobotCommandStates.Failed, now, loadTimeout.Reason);
                    await repository.RecordMapLoadFailureAsync(loadMap.RobotId, loadTimeout.Reason, now, ct);
                    return new(null);
                }
                if (loadMap.State == RobotCommandStates.Pending)
                {
                    loadMap.Deliver(poll.StreamId, now);
                    return new(loadMap);
                }
                if (loadMap.DeliveredStreamId == poll.StreamId)
                    return new(loadMap);
                return new(null);
            }
        }

        // StartNav/StopNav are delivered before the stream check (Nav2 may not be running yet).
        if (robot is not null && poiCheckRuns is not null && await poiCheckRuns.FindOpenNavCommandAsync(robot.Id, ct) is not null)
        {
            var lockedRobot = await poiCheckRuns.LockPhysicalRobotAsync(robot.Id, ct);
            var navCommand = await poiCheckRuns.LockOpenNavCommandAsync(robot.Id, ct);
            if (navCommand is not null)
            {
                if (RobotCommandTimeouts.Decide(navCommand, null, now, settings) is { } navTimeout)
                {
                    if (navTimeout.State == RobotCommandStates.Expired)
                        navCommand.Expire(now, navTimeout.Reason);
                    else
                        navCommand.Finish(RobotCommandStates.Failed, now, navTimeout.Reason);
                    if (lockedRobot is not null && navCommand.Kind != RobotCommandKinds.SetInitialPose)
                    {
                        lockedRobot.LastNavErrorCode = navTimeout.Reason;
                        lockedRobot.LastNavErrorMessage = "Quá thời gian chờ phản hồi lệnh dẫn đường.";
                        lockedRobot.LastNavErrorAt = now;
                        navNotifier?.RobotNavUpdated(lockedRobot.Id, lockedRobot.NavActive, null);
                    }
                    return new(null);
                }
                if (navCommand.State == RobotCommandStates.Pending)
                {
                    navCommand.Deliver(poll.StreamId, now);
                    return new(navCommand);
                }
                // ADR-0094 update 2026-12-20: fleet_service restarts the bridge (map loaded, mode change) and a bridge
                // rotates its stream; a StartNav/StopNav delivered to the old stream would otherwise wait out its whole
                // answer window while Nav2 is already up. Both are idempotent on the robot (`robot nav-control` answers
                // NAV_STATE at once), and the same bridge ignores a command id it has already seen.
                if (RobotCommandKinds.IsNav(navCommand.Kind) && navCommand.DeliveredStreamId != poll.StreamId)
                    navCommand.Redeliver(poll.StreamId);
                if (navCommand.DeliveredStreamId == poll.StreamId)
                    return new(navCommand);
                return new(null);
            }
        }

        var snapshot = RobotTelemetry.Latest(telemetry, poll.RobotCode);
        if (snapshot is null || snapshot.Report.StreamId != poll.StreamId || now - snapshot.ReceivedAt > settings.MaxTelemetryAge)
            throw new ConflictException("Stream này không phải stream telemetry hiện tại của robot.", "STREAM_NOT_CURRENT");

        // POI_CHECK GoTo & Cancel run regardless of Tour's FleetCommands:Enabled.
        if (robot is not null && poiCheckRuns is not null)
        {
            if (await poiCheckRuns.FindOpenPoiCheckCancelForRobotAsync(robot.Id, ct) is not null)
            {
                var standaloneCancel = await poiCheckRuns.LockOpenPoiCheckCancelForRobotAsync(robot.Id, ct);
                if (standaloneCancel is not null)
                {
                    if (RobotCommandTimeouts.Decide(standaloneCancel, poll.StreamId, now, settings) is { } cancelTimeout)
                        standaloneCancel.MarkUnknown(now, cancelTimeout.Reason);
                    if (standaloneCancel.IsOpen)
                    {
                        if (standaloneCancel.State == RobotCommandStates.Pending)
                            standaloneCancel.Deliver(poll.StreamId, now);
                        return new(standaloneCancel);
                    }
                }
            }

            if (await poiCheckRuns.FindOpenPoiCheckGoToAsync(robot.Id, ct) is not null)
            {
                var poiGoTo = await poiCheckRuns.LockOpenPoiCheckGoToAsync(robot.Id, ct);
                if (poiGoTo is not null)
                {
                    var poiCancel = await poiCheckRuns.LockOpenPoiCheckCancelAsync(poiGoTo.Id, ct);
                    var run = await poiCheckRuns.LockByCommandIdAsync(poiGoTo.Id, ct);

                    if (RobotCommandTimeouts.Decide(poiGoTo, poll.StreamId, now, settings) is { } goToTimeout)
                    {
                        if (goToTimeout.State == RobotCommandStates.Expired)
                            poiGoTo.Expire(now, goToTimeout.Reason);
                        else
                        {
                            poiGoTo.Finish(RobotCommandStates.Failed, now, goToTimeout.Reason);
                            if (poiCancel is null)
                            {
                                poiCancel = RobotCommand.CancelOfPoiCheck(poiGoTo, now, null);
                                poiCheckRuns.Add(poiCancel);
                            }
                        }
                        if (run is not null && PoiCheckRunStatuses.IsOpen(run.Status))
                        {
                            run.Status = PoiCheckRunStatuses.TimedOut;
                            run.Result = PoiCheckRunResults.Fail;
                            run.FailureCode = goToTimeout.Reason;
                            run.FailureMessage = "Quá thời gian thực hiện lệnh kiểm tra POI.";
                            run.FinishedAt = now;
                            poiCheckRuns.AddAuditLog(new AuditLog
                            {
                                RobotId = run.PhysicalRobotId,
                                Action = "POI_CHECK_RUN_TIMED_OUT",
                                EntityType = "PoiCheckRun",
                                EntityId = run.Id.ToString("D"),
                                ResultCode = goToTimeout.Reason,
                                OccurredAt = now
                            });
                            navNotifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
                        }
                    }
                    if (poiCancel is not null && RobotCommandTimeouts.Decide(poiCancel, poll.StreamId, now, settings) is { } cancelTimeout)
                        poiCancel.MarkUnknown(now, cancelTimeout.Reason);

                    if (poiCancel is { IsOpen: true })
                    {
                        if (poiCancel.State == RobotCommandStates.Pending)
                            poiCancel.Deliver(poll.StreamId, now);
                        return new(poiCancel);
                    }
                    if (!poiGoTo.IsOpen || poiGoTo.State == RobotCommandStates.Unknown)
                        return new(null);
                    if (poiGoTo.State == RobotCommandStates.Pending && !(robot.NavActive && RobotStillReady(snapshot.Report, poiGoTo)))
                        return new(null);
                    if (poiGoTo.State == RobotCommandStates.Pending)
                    {
                        poiGoTo.Deliver(poll.StreamId, now);
                        if (run is not null && run.Status == PoiCheckRunStatuses.Queued)
                        {
                            run.Status = PoiCheckRunStatuses.Running;
                            poiCheckRuns.AddAuditLog(new AuditLog
                            {
                                RobotId = run.PhysicalRobotId,
                                Action = "POI_CHECK_RUN_RUNNING",
                                EntityType = "PoiCheckRun",
                                EntityId = run.Id.ToString("D"),
                                ResultCode = "DELIVERED",
                                OccurredAt = now
                            });
                            navNotifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
                        }
                    }
                    return new(poiGoTo);
                }
            }
        }

        // ADR-0098: ROUTE_TEST GoTo & Cancel follow the POI_CHECK rules above (no Tour, no FleetCommands:Enabled).
        if (robot is not null && routeTests is not null &&
            await routeTests.PollAsync(robot, snapshot.Report, poll.StreamId, now, RobotStillReady, ct) is { } routeTestCommand)
            return new(routeTestCommand);

        if (robot is null || await repository.FindOpenCommandTourAsync(robot.Id, ct) is not { } tourId) return new(null);
        var tour = await registrations.LockTourAsync(tourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour của lệnh.");
        if (await repository.LockOpenGoToAsync(tourId, ct) is not { } goTo) return new(null);
        var cancel = await repository.LockOpenCancelAsync(goTo.Id, ct);

        foreach (var command in new[] { goTo, cancel })
            if (command is not null && RobotCommandTimeouts.Decide(command, poll.StreamId, now, settings) is { } timeout)
                RobotCommandTimeouts.Apply(repository, tour, command, timeout, telemetryFresh: true, now);

        if (cancel is { IsOpen: true })
            return new(Deliver(tour, cancel, poll.StreamId, now));
        if (!goTo.IsOpen || goTo.State == RobotCommandStates.Unknown || !settings.Enabled) return new(null);
        if (goTo.State == RobotCommandStates.Pending && !(CanSendMovement(tour, robot) && RobotStillReady(snapshot.Report, goTo))) return new(null);
        return new(Deliver(tour, goTo, poll.StreamId, now));
    }

    private static bool CanSendMovement(Tour tour, Robot robot) => tour.State == TourRuntime.Running &&
        tour.OperationalStatus == TourRuntime.Normal && robot.IsDispatchEnabled && !robot.NeedsInspection;

    /// <summary>
    /// Start and Next checked the robot up to one accept window ago; it may have lost its position or been stopped since.
    /// Judged from the report that already passed the stream check. A GoTo left undelivered is the sweeper's to expire.
    /// </summary>
    private static bool RobotStillReady(FleetTelemetryReport report, RobotCommand goTo) =>
        report.Localized == true && report.MotionReady == true && report.Status == "IDLE" &&
        report.MapKey == goTo.MapKey && report.FrameId == goTo.FrameId;

    private RobotCommand Deliver(Tour tour, RobotCommand command, Guid streamId, DateTimeOffset now)
    {
        if (command.State != RobotCommandStates.Pending) return command;
        command.Deliver(streamId, now);
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = TourLifecycleEvents.CommandDelivered, OccurredAt = now, RobotId = command.RobotId,
            RouteId = tour.ActiveRouteId, LegId = command.LegId, LegKind = command.LegKind, CommandId = command.Id
        });
        return command;
    }
}
