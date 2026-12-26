using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;

public sealed class SweepRobotCommandCommandHandler(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, IFleetTelemetryStore telemetry, FleetCommandSettings settings, TimeProvider clock,
    MappingSessionLifecycle? mapping = null, IPoiCheckRunRepository? poiCheckRuns = null,
    ITechnicalNavAndPoiCheckNotifier? navNotifier = null, RouteRobotTestProgress? routeTests = null,
    IRobotCommandPollTracker? polls = null)
    : IRequestHandler<SweepRobotCommandCommand, bool>
{
    public async Task<bool> Handle(SweepRobotCommandCommand sweep, CancellationToken ct)
    {
        if (await robotCommands.FindAsync(sweep.CommandId, ct) is not { } known) return false;
        if (RobotCommandKinds.IsMapping(known.Kind))
        {
            if (mapping is null) return false;
            await mapping.LockRobotAsync(known.RobotId, ct);
            if (await robotCommands.LockAsync(sweep.CommandId, ct) is not { } mappingCommand) return false;
            var nowMapping = clock.GetUtcNow();
            if (RobotCommandTimeouts.Decide(mappingCommand, null, nowMapping, settings) is null) return false;
            await mapping.OnTimeoutAsync(mappingCommand, nowMapping, ct);
            return true;
        }
        if (known.Kind == RobotCommandKinds.LoadMap)
        {
            if (await robotCommands.LockAsync(sweep.CommandId, ct) is not { } loadMap) return false;
            var nowLoad = clock.GetUtcNow();
            if (RobotCommandTimeouts.Decide(loadMap, null, nowLoad, settings) is not { } loadTimeout) return false;
            if (loadTimeout.State == RobotCommandStates.Expired)
                loadMap.Expire(nowLoad, loadTimeout.Reason);
            else
                loadMap.Finish(RobotCommandStates.Failed, nowLoad, loadTimeout.Reason);
            await robotCommands.RecordMapLoadFailureAsync(loadMap.RobotId, loadTimeout.Reason, nowLoad, ct);
            return true;
        }
        if (RobotCommandKinds.IsNavGroup(known.Kind))
        {
            if (poiCheckRuns is null) return false;
            var robot = await poiCheckRuns.LockPhysicalRobotAsync(known.RobotId, ct);
            if (await robotCommands.LockAsync(sweep.CommandId, ct) is not { } navCommand) return false;
            var nowNav = clock.GetUtcNow();
            if (RobotCommandTimeouts.Decide(navCommand, null, nowNav, settings) is not { } navTimeout) return false;
            if (navTimeout.State == RobotCommandStates.Expired)
                navCommand.Expire(nowNav, navTimeout.Reason);
            else
                navCommand.Finish(RobotCommandStates.Failed, nowNav, navTimeout.Reason);
            // A lost /initialpose says nothing about Nav2 itself, so it leaves no navigation error (as in poll).
            if (robot is not null && navCommand.Kind != RobotCommandKinds.SetInitialPose)
            {
                robot.LastNavErrorCode = navTimeout.Reason;
                robot.LastNavErrorMessage = "Quá thời gian chờ phản hồi lệnh dẫn đường.";
                robot.LastNavErrorAt = nowNav;
                navNotifier?.RobotNavUpdated(robot.Id, robot.NavActive, null);
            }
            return true;
        }
        if (known.Purpose == RobotCommandPurposes.PoiCheck)
        {
            if (poiCheckRuns is null) return false;
            await poiCheckRuns.LockPhysicalRobotAsync(known.RobotId, ct);
            if (await robotCommands.LockAsync(sweep.CommandId, ct) is not { } poiCommand) return false;
            var nowPoi = clock.GetUtcNow();
            var poiSnapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(poiCommand.RobotId, ct));
            if (RobotCommandTimeouts.Decide(poiCommand, poiSnapshot?.Report.StreamId, nowPoi, settings) is not { } poiTimeout)
                return false;

            if (poiCommand.Kind == RobotCommandKinds.GoTo)
            {
                if (poiTimeout.State == RobotCommandStates.Expired)
                    poiCommand.Expire(nowPoi, poiTimeout.Reason);
                else
                {
                    poiCommand.Finish(RobotCommandStates.Failed, nowPoi, poiTimeout.Reason);
                    if (await robotCommands.LockOpenCancelOfAsync(poiCommand.Id, ct) is null)
                        robotCommands.Add(RobotCommand.CancelOfPoiCheck(poiCommand, nowPoi, null));
                }

                var run = await poiCheckRuns.LockByCommandIdAsync(poiCommand.Id, ct);
                if (run is not null && PoiCheckRunStatuses.IsOpen(run.Status))
                {
                    run.Status = PoiCheckRunStatuses.TimedOut;
                    run.Result = PoiCheckRunResults.Fail;
                    run.FailureCode = poiTimeout.Reason;
                    run.FailureMessage = "Quá thời gian thực hiện lệnh kiểm tra POI.";
                    run.FinishedAt = nowPoi;
                    poiCheckRuns.AddAuditLog(new AuditLog
                    {
                        RobotId = run.PhysicalRobotId,
                        Action = "POI_CHECK_RUN_TIMED_OUT",
                        EntityType = "PoiCheckRun",
                        EntityId = run.Id.ToString("D"),
                        ResultCode = poiTimeout.Reason,
                        OccurredAt = nowPoi
                    });
                    navNotifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
                }
            }
            else if (poiCommand.Kind == RobotCommandKinds.Cancel)
            {
                poiCommand.MarkUnknown(nowPoi, poiTimeout.Reason);
            }
            return true;
        }
        if (known.Purpose == RobotCommandPurposes.RouteTest)
        {
            // ADR-0098: the POI check's timeout rule; the run is Aborted and a delivered GoTo gets a Cancel by target. A robot
            // silent for RouteRobotTestProgress.DisconnectedAfter with a delivered leg is a lost connection (18/12/2026).
            if (routeTests is null) return false;
            if (poiCheckRuns is not null) await poiCheckRuns.LockPhysicalRobotAsync(known.RobotId, ct);
            if (await robotCommands.LockAsync(sweep.CommandId, ct) is not { } routeCommand) return false;
            var nowRoute = clock.GetUtcNow();
            var routeSnapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(routeCommand.RobotId, ct));
            if ((RobotCommandTimeouts.Decide(routeCommand, routeSnapshot?.Report.StreamId, nowRoute, settings) ??
                 RouteRobotTestProgress.Disconnected(routeCommand, polls?.LastPollAt(routeCommand.RobotId), nowRoute)) is not { } routeTimeout)
                return false;
            await routeTests.TimeOutAsync(routeCommand, routeTimeout, nowRoute, ct);
            return true;
        }
        if (known.TourId is not { } tourId || await registrations.LockTourAsync(tourId, ct) is not { } tour) return false;
        if (await robotCommands.LockAsync(sweep.CommandId, ct) is not { } command) return false;

        var now = clock.GetUtcNow();
        var snapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(command.RobotId, ct));
        if (RobotCommandTimeouts.Decide(command, snapshot?.Report.StreamId, now, settings) is not { } timeout) return false;
        var fresh = snapshot is not null && now - snapshot.ReceivedAt <= settings.MaxTelemetryAge;
        RobotCommandTimeouts.Apply(repository, tour, command, timeout, fresh, now);
        return true;
    }
}
