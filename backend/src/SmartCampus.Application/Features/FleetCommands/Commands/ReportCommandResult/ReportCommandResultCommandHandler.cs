using System.Globalization;
using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;

/// <summary>
/// Records one robot result under the Tour lock (ADR-0042 §3). The acknowledgement follows the commit, an exact repeat has
/// no further effect, and only a result for the Tour's current leg moves the Tour; any other is recorded and changes nothing.
/// Accepted whatever <c>FleetCommands:Enabled</c> says: what the robot reports it did is never refused.
/// </summary>
public sealed class ReportCommandResultCommandHandler(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, TimeProvider clock, ITourVoteRepository votes, MappingSessionLifecycle? mapping = null,
    IPoiCheckRunRepository? poiCheckRuns = null, FleetCommandSettings? settings = null,
    ITechnicalNavAndPoiCheckNotifier? navNotifier = null, RouteRobotTestProgress? routeTests = null,
    RobotLegEvidenceRecorder? legEvidence = null)
    : IRequestHandler<ReportCommandResultCommand, CommandResultAck>
{
    public async Task<CommandResultAck> Handle(ReportCommandResultCommand result, CancellationToken ct)
    {
        var known = await robotCommands.FindAsync(result.CommandId, ct);
        if (known is null || await revisions.GetRobotCodeAsync(known.RobotId, ct) != result.RobotCode)
            throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (known.Kind == RobotCommandKinds.LoadMap)
            return await HandleLoadMapAsync(result, ct);
        if (RobotCommandKinds.IsMapping(known.Kind))
            return await HandleMappingAsync(known.RobotId, result, ct);
        if (RobotCommandKinds.IsNav(known.Kind))
            return await HandleNavAsync(known.RobotId, result, ct);
        if (known.Kind == RobotCommandKinds.SetInitialPose)
            return await HandleInitialPoseAsync(known.RobotId, result, ct);
        if (known.Purpose == RobotCommandPurposes.PoiCheck)
            return await HandlePoiCheckAsync(known.RobotId, result, ct);
        if (known.Purpose == RobotCommandPurposes.RouteTest)
            return await HandleRouteTestAsync(known.RobotId, result, ct);

        var tour = await registrations.LockTourAsync(known.TourId!.Value, ct) ?? throw new NotFoundException("Không tìm thấy Tour của lệnh.");
        var command = await robotCommands.LockAsync(result.CommandId, ct) ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");

        if (result.LegId is null || command.LegId != result.LegId)
            throw new ConflictException("Kết quả không thuộc chặng của lệnh.", "RESULT_CONFLICT");
        if (command.DeliveredStreamId is null)
            throw NotAllowed();
        if (command.DeliveredStreamId != result.StreamId)
            throw new ConflictException("Kết quả không đến từ stream đã nhận lệnh.", "RESULT_STREAM_MISMATCH");

        var eventType = EventType(result.Phase);
        var content = Content(result);
        if (await repository.FindCommandEventAsync(command.Id, eventType, ct) is { } recorded)
            return Stored(recorded) == content ? new(true, true, command.State)
                : throw new ConflictException("Phase này đã được ghi với nội dung khác.", "RESULT_CONFLICT");

        var now = clock.GetUtcNow();
        var wasUnknown = command.State == RobotCommandStates.Unknown;
        Transition(command, result, now);
        // ADR-0098: every TOUR leg that arrives is cumulative evidence for its route leg; it only records, never decides.
        if (legEvidence is not null && command.Kind == RobotCommandKinds.GoTo && command.State == RobotCommandStates.Arrived)
            await legEvidence.RecordTourArrivalAsync(tour, command, result.ArrivedPose, now, ct);
        var current = command.Kind == RobotCommandKinds.GoTo && !wasUnknown && tour.State == TourRuntime.Running &&
            tour.OperationalStatus == TourRuntime.Normal && tour.CurrentLegId == command.LegId;
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = eventType, OccurredAt = now, RobotId = command.RobotId, RouteId = tour.ActiveRouteId,
            LegId = command.LegId, LegKind = command.LegKind, CommandId = command.Id, ReasonCode = result.Reason,
            DataJson = JsonSerializer.Serialize(new { result = content, applied = current })
        });
        // An open Cancel on a running Tour's current leg is the Operator's pause (End Early leaves the Tour CANCELLED).
        var pauseRequested = false;
        if (command.Kind == RobotCommandKinds.GoTo && !command.IsOpen &&
            await robotCommands.LockOpenCancelOfAsync(command.Id, ct) is { } cancel)
        {
            cancel.CloseCancel(now);
            pauseRequested = true;
        }
        if (current) await ApplyToTourAsync(tour, command, pauseRequested, now, ct);
        return new(true, false, command.State);
    }

    /// <summary>
    /// ADR-0092: StartMapping/StopMapping results follow the LoadMap rules (no LegId, the receiving stream, repeats by state),
    /// then move the mapping session. Lock order as every mapping writer: robot, session, command.
    /// </summary>
    private async Task<CommandResultAck> HandleMappingAsync(Guid robotId, ReportCommandResultCommand result, CancellationToken ct)
    {
        if (mapping is null) throw NotAllowed();
        await mapping.LockRobotAsync(robotId, ct);
        var command = await robotCommands.LockAsync(result.CommandId, ct)
            ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (CheckConfigurationResult(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        switch (result.Phase, command.State)
        {
            case (CommandResultPhases.Accepted, RobotCommandStates.Delivered):
                command.Accept(now);
                break;
            case (CommandResultPhases.Rejected, RobotCommandStates.Delivered):
                command.Reject(now, result.Reason);
                break;
            case (CommandResultPhases.Terminal, RobotCommandStates.Delivered or RobotCommandStates.Accepted):
                command.Finish(result.Outcome!, now, result.Reason);
                break;
            default:
                throw NotAllowed();
        }
        await mapping.OnResultAsync(command, result.MapLoad?.PackageSha256, now, ct);
        return new(true, false, command.State);
    }

    private async Task<CommandResultAck> HandleNavAsync(Guid robotId, ReportCommandResultCommand result, CancellationToken ct)
    {
        if (poiCheckRuns is null) throw NotAllowed();
        var robot = await poiCheckRuns.LockPhysicalRobotAsync(robotId, ct)
            ?? throw new NotFoundException("Physical robot", robotId);
        var command = await robotCommands.LockAsync(result.CommandId, ct)
            ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (CheckConfigurationResult(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        switch (result.Phase, command.State)
        {
            case (CommandResultPhases.Accepted, RobotCommandStates.Delivered):
                command.Accept(now);
                return new(true, false, command.State);
            case (CommandResultPhases.Rejected, RobotCommandStates.Delivered):
                command.Reject(now, result.Reason);
                robot.LastNavErrorCode = result.Reason ?? "REJECTED";
                robot.LastNavErrorMessage = result.MapLoad?.LogTail;
                robot.LastNavErrorAt = now;
                navNotifier?.RobotNavUpdated(robot.Id, robot.NavActive, null);
                return new(true, false, command.State);
            case (CommandResultPhases.Terminal, RobotCommandStates.Delivered or RobotCommandStates.Accepted):
                command.Finish(result.Outcome!, now, result.Reason);
                if (result.Outcome == RobotCommandStates.Arrived)
                {
                    robot.NavActive = result.MapLoad?.NavActive ?? (command.Kind == RobotCommandKinds.StartNav);
                    robot.NavChangedAt = now;
                    robot.LastNavErrorCode = null;
                    robot.LastNavErrorMessage = null;
                    robot.LastNavErrorAt = null;
                }
                else
                {
                    if (result.MapLoad?.NavActive is { } navActive)
                    {
                        robot.NavActive = navActive;
                        robot.NavChangedAt = now;
                    }
                    robot.LastNavErrorCode = result.Reason ?? (command.Kind == RobotCommandKinds.StartNav ? "NAV_START_FAILED" : "NAV_STOP_FAILED");
                    robot.LastNavErrorMessage = result.MapLoad?.LogTail;
                    robot.LastNavErrorAt = now;
                }
                navNotifier?.RobotNavUpdated(robot.Id, robot.NavActive, null);
                return new(true, false, command.State);
            default:
                throw NotAllowed();
        }
    }

    private async Task<CommandResultAck> HandleInitialPoseAsync(Guid robotId, ReportCommandResultCommand result, CancellationToken ct)
    {
        if (poiCheckRuns is null) throw NotAllowed();
        var robot = await poiCheckRuns.LockPhysicalRobotAsync(robotId, ct)
            ?? throw new NotFoundException("Physical robot", robotId);
        var command = await robotCommands.LockAsync(result.CommandId, ct)
            ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (CheckConfigurationResult(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        switch (result.Phase, command.State)
        {
            case (CommandResultPhases.Accepted, RobotCommandStates.Delivered):
                command.Accept(now);
                return new(true, false, command.State);
            case (CommandResultPhases.Rejected, RobotCommandStates.Delivered):
                command.Reject(now, result.Reason);
                return new(true, false, command.State);
            case (CommandResultPhases.Terminal, RobotCommandStates.Delivered or RobotCommandStates.Accepted):
                command.Finish(result.Outcome!, now, result.Reason);
                if (result.Outcome == RobotCommandStates.Arrived)
                    robot.LastInitialPoseAt = now;
                await poiCheckRuns.FlushAsync(ct);
                return new(true, false, command.State);
            default:
                throw NotAllowed();
        }
    }

    private async Task<CommandResultAck> HandlePoiCheckAsync(Guid robotId, ReportCommandResultCommand result, CancellationToken ct)
    {
        if (poiCheckRuns is null) throw NotAllowed();
        await poiCheckRuns.LockPhysicalRobotAsync(robotId, ct);
        var command = await robotCommands.LockAsync(result.CommandId, ct)
            ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (CheckConfigurationResult(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        if (command.Kind == RobotCommandKinds.Cancel)
            return StandaloneCancelResult(command, result, now);

        if (!command.IsOpen && result.Phase == CommandResultPhases.Terminal)
            return new(true, true, command.State);

        var wasUnknown = command.State == RobotCommandStates.Unknown;
        Transition(command, result, now);

        if (command.Kind != RobotCommandKinds.GoTo || wasUnknown)
            return new(true, false, command.State);

        var run = await poiCheckRuns.LockByCommandIdAsync(command.Id, ct);
        if (!command.IsOpen && await robotCommands.LockOpenCancelOfAsync(command.Id, ct) is { } cancel)
            cancel.CloseCancel(now);

        if (run is null || !PoiCheckRunStatuses.IsOpen(run.Status))
            return new(true, false, command.State);

        if (command.State == RobotCommandStates.Rejected)
        {
            run.Status = PoiCheckRunStatuses.Failed;
            run.Result = PoiCheckRunResults.Fail;
            run.FailureCode = result.Reason ?? "REJECTED";
            run.FailureMessage = "Robot từ chối lệnh kiểm tra POI.";
            run.FinishedAt = now;
            poiCheckRuns.AddAuditLog(new AuditLog
            {
                RobotId = run.PhysicalRobotId,
                Action = "POI_CHECK_RUN_FAILED",
                EntityType = "PoiCheckRun",
                EntityId = run.Id.ToString("D"),
                ResultCode = run.FailureCode,
                OccurredAt = now
            });
            navNotifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
        }
        else if (command.State == RobotCommandStates.Arrived)
        {
            var eval = PoiArrivalEvaluator.Evaluate(
                run.MapVersionId,
                (double)command.X!.Value,
                (double)command.Y!.Value,
                (double)command.Yaw!.Value,
                result.ArrivedPose?.X,
                result.ArrivedPose?.Y,
                result.ArrivedPose?.YawDeg,
                result.ArrivedPose?.FrameId,
                result.ArrivedPose?.MapVersionId,
                settings ?? new FleetCommandSettings());

            run.ArrivedX = result.ArrivedPose?.X;
            run.ArrivedY = result.ArrivedPose?.Y;
            run.ArrivedYawDeg = result.ArrivedPose?.YawDeg;
            run.DistanceErrorM = eval.DistanceErrorM;
            run.YawErrorDeg = eval.YawErrorDeg;

            if (eval.IsWithinTolerance)
            {
                run.Status = PoiCheckRunStatuses.Arrived;
            }
            else if (!eval.IsMapMatch)
            {
                run.Status = PoiCheckRunStatuses.Failed;
                run.Result = PoiCheckRunResults.Fail;
                run.FailureCode = eval.FailureCode;
                run.FailureMessage = eval.FailureMessage;
                run.FinishedAt = now;
            }
            else
            {
                run.Status = PoiCheckRunStatuses.Deviated;
                run.Result = PoiCheckRunResults.Fail;
                run.FailureCode = eval.FailureCode;
                run.FailureMessage = eval.FailureMessage;
                run.FinishedAt = now;
            }
            poiCheckRuns.AddAuditLog(new AuditLog
            {
                RobotId = run.PhysicalRobotId,
                Action = run.Status switch
                {
                    PoiCheckRunStatuses.Arrived => "POI_CHECK_RUN_ARRIVED",
                    PoiCheckRunStatuses.Deviated => "POI_CHECK_RUN_DEVIATED",
                    _ => "POI_CHECK_RUN_FAILED"
                },
                EntityType = "PoiCheckRun",
                EntityId = run.Id.ToString("D"),
                ResultCode = run.FailureCode ?? run.Status,
                OccurredAt = now
            });
            navNotifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
        }
        else if (command.State is RobotCommandStates.Failed or RobotCommandStates.Cancelled)
        {
            run.Status = command.State == RobotCommandStates.Cancelled ? PoiCheckRunStatuses.Cancelled : PoiCheckRunStatuses.Failed;
            run.Result = PoiCheckRunResults.Fail;
            run.FailureCode = result.Reason ?? (command.State == RobotCommandStates.Cancelled ? "CANCELLED" : "NAVIGATION_FAILED");
            run.FailureMessage = command.State == RobotCommandStates.Cancelled
                ? "Lệnh kiểm tra POI đã bị hủy."
                : "Robot điều hướng tới POI thất bại.";
            run.FinishedAt = now;
            poiCheckRuns.AddAuditLog(new AuditLog
            {
                RobotId = run.PhysicalRobotId,
                Action = run.Status == PoiCheckRunStatuses.Cancelled ? "POI_CHECK_RUN_CANCELLED" : "POI_CHECK_RUN_FAILED",
                EntityType = "PoiCheckRun",
                EntityId = run.Id.ToString("D"),
                ResultCode = run.FailureCode,
                OccurredAt = now
            });
            navNotifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
        }

        return new(true, false, command.State);
    }

    /// <summary>
    /// ADR-0098: a ROUTE_TEST result, handled like a POI_CHECK one (robot lock, the configuration checks, Cancel by target),
    /// then the run moves leg by leg in <see cref="RouteRobotTestProgress"/>.
    /// </summary>
    private async Task<CommandResultAck> HandleRouteTestAsync(Guid robotId, ReportCommandResultCommand result, CancellationToken ct)
    {
        if (routeTests is null) throw NotAllowed();
        if (poiCheckRuns is not null) await poiCheckRuns.LockPhysicalRobotAsync(robotId, ct);
        var command = await robotCommands.LockAsync(result.CommandId, ct)
            ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (CheckConfigurationResult(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        if (command.Kind == RobotCommandKinds.Cancel)
            return StandaloneCancelResult(command, result, now);
        if (!command.IsOpen && result.Phase == CommandResultPhases.Terminal)
            return new(true, true, command.State);

        var wasUnknown = command.State == RobotCommandStates.Unknown;
        Transition(command, result, now);
        if (command.Kind == RobotCommandKinds.GoTo && !wasUnknown && !command.IsOpen)
            await routeTests.OnGoToFinishedAsync(command, result.ArrivedPose, now, ct);
        return new(true, false, command.State);
    }

    /// <summary>
    /// A Cancel by targetCommandId outside a Tour (POI_CHECK, ROUTE_TEST): accepted or not, it has nothing left to do once
    /// answered; a refusal is recorded as REJECTED.
    /// </summary>
    private static CommandResultAck StandaloneCancelResult(RobotCommand command, ReportCommandResultCommand result, DateTimeOffset now)
    {
        if (result.Phase == CommandResultPhases.Accepted && command.State == RobotCommandStates.Delivered)
            command.CloseCancel(now);
        else if (result.Phase == CommandResultPhases.Rejected && command.State == RobotCommandStates.Delivered)
            command.Reject(now, result.Reason);
        else if (command.IsOpen)
            command.CloseCancel(now);
        return new(true, false, command.State);
    }

    /// <summary>The checks LoadMap and mapping results share; returns the acknowledgement of an exact repeat.</summary>
    private static CommandResultAck? CheckConfigurationResult(RobotCommand command, ReportCommandResultCommand result)
    {
        if (result.LegId is not null)
            throw new ConflictException($"Lệnh {command.Kind} không có LegId.", "RESULT_CONFLICT");
        if (command.DeliveredStreamId is null)
            throw NotAllowed();
        // ADR-0094 update 2026-12-20: a StartNav/StopNav may be redelivered to a newer stream while the bridge that took
        // it first still answers on its own (rotated) stream. Its answer is a fact about this robot's Nav2, so any stream
        // of the robot may give it; the first TERMINAL still wins and a different second one is RESULT_CONFLICT.
        if (command.DeliveredStreamId != result.StreamId && !RobotCommandKinds.IsNav(command.Kind))
            throw new ConflictException("Kết quả không đến từ stream đã nhận lệnh.", "RESULT_STREAM_MISMATCH");

        // Exact repeat checks (no TourId, so idempotency is checked directly against command state).
        if (result.Phase == CommandResultPhases.Accepted && command.State == RobotCommandStates.Accepted)
            return new(true, true, command.State);
        if (result.Phase == CommandResultPhases.Rejected && command.State == RobotCommandStates.Rejected)
            return command.ReasonCode == result.Reason ? new(true, true, command.State)
                : throw new ConflictException("Phase này đã được ghi với nội dung khác.", "RESULT_CONFLICT");
        if (result.Phase == CommandResultPhases.Terminal && command.State is RobotCommandStates.Arrived or RobotCommandStates.Failed or RobotCommandStates.Cancelled)
            return command.State == result.Outcome && command.ReasonCode == result.Reason ? new(true, true, command.State)
                : throw new ConflictException("Phase này đã được ghi với nội dung khác.", "RESULT_CONFLICT");
        return null;
    }

    private async Task<CommandResultAck> HandleLoadMapAsync(ReportCommandResultCommand result, CancellationToken ct)
    {
        var command = await robotCommands.LockAsync(result.CommandId, ct)
            ?? throw new NotFoundException("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");
        if (CheckConfigurationResult(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        switch (result.Phase, command.State)
        {
            case (CommandResultPhases.Accepted, RobotCommandStates.Delivered):
                command.Accept(now);
                return new(true, false, command.State);
            case (CommandResultPhases.Rejected, RobotCommandStates.Delivered):
                command.Reject(now, result.Reason);
                await robotCommands.RecordMapLoadFailureAsync(command.RobotId, result.Reason ?? "REJECTED", now, ct);
                if (command.MapVersionId is null && mapping is not null)
                {
                    await mapping.LockRobotAsync(command.RobotId, ct);
                    await mapping.EnsureStartAfterUnloadAsync(command.RobotId, now, ct);
                }
                return new(true, false, command.State);
            case (CommandResultPhases.Terminal, RobotCommandStates.Delivered or RobotCommandStates.Accepted):
                if (result.Outcome == RobotCommandStates.Arrived)
                {
                    if (result.MapLoad is { } payload && command.MapVersionId is { } expectedMapId)
                    {
                        if (payload.MapVersionId is { } actualMapId && actualMapId != expectedMapId)
                            throw new ConflictException("mapVersionId trong kết quả không khớp lệnh.", "RESULT_CONFLICT");
                        if (!string.IsNullOrWhiteSpace(payload.PackageSha256) && command.PackageSha256 is not null &&
                            !string.Equals(payload.PackageSha256.Trim(), Convert.ToHexStringLower(command.PackageSha256), StringComparison.OrdinalIgnoreCase))
                            throw new ConflictException("packageSha256 trong kết quả không khớp lệnh.", "RESULT_CONFLICT");
                    }
                    command.Finish(RobotCommandStates.Arrived, now, result.Reason);
                    await robotCommands.RecordMapLoadSuccessAsync(command.RobotId, command.MapVersionId, command.PackageSha256, now, ct);
                }
                else if (result.Outcome == RobotCommandStates.Failed)
                {
                    command.Finish(RobotCommandStates.Failed, now, result.Reason);
                    await robotCommands.RecordMapLoadFailureAsync(command.RobotId, result.Reason ?? "LOAD_FAILED", now, ct);
                }
                else
                {
                    command.Finish(result.Outcome!, now, result.Reason);
                }
                if (command.MapVersionId is null && mapping is not null)
                {
                    await mapping.LockRobotAsync(command.RobotId, ct);
                    await mapping.EnsureStartAfterUnloadAsync(command.RobotId, now, ct);
                }
                return new(true, false, command.State);
            default:
                throw NotAllowed();
        }
    }

    private static void Transition(RobotCommand command, ReportCommandResultCommand result, DateTimeOffset now)
    {
        switch (result.Phase, command.State)
        {
            case (CommandResultPhases.Accepted, RobotCommandStates.Delivered):
                command.Accept(now);
                break;
            case (CommandResultPhases.Accepted, RobotCommandStates.Unknown):
                break; // A late ACCEPTED is recorded; the command stays UNKNOWN.
            case (CommandResultPhases.Rejected, RobotCommandStates.Delivered):
                command.Reject(now, result.Reason);
                break;
            case (CommandResultPhases.Terminal, RobotCommandStates.Delivered or RobotCommandStates.Accepted or RobotCommandStates.Unknown)
                when command.Kind == RobotCommandKinds.GoTo:
                command.Finish(result.Outcome!, now, result.Reason);
                break;
            default:
                throw NotAllowed();
        }
    }

    private async Task ApplyToTourAsync(Tour tour, RobotCommand command, bool pauseRequested, DateTimeOffset now, CancellationToken ct)
    {
        // The leg ended without arriving while the Operator asked it to stop: the robot is stopped on purpose.
        if (pauseRequested && command.State is RobotCommandStates.Cancelled or RobotCommandStates.Failed or RobotCommandStates.Rejected)
        {
            tour.Pause(now);
            repository.AddEvent(new TourEvent
            {
                TourId = tour.Id, EventType = TourLifecycleEvents.Paused, OccurredAt = now, RobotId = command.RobotId,
                RouteId = tour.ActiveRouteId, LegId = command.LegId, LegKind = command.LegKind, CommandId = command.Id,
                ReasonCode = command.ReasonCode
            });
        }
        else if (command.State == RobotCommandStates.Rejected)
            tour.RequireAssistance(TourRuntime.CommandRejected, now);
        else if (command.State == RobotCommandStates.Arrived)
            await TourLegArrival.ApplyAsync(repository, revisions, votes, tour, command, null, now, ct);
        // A CANCELLED nobody asked for during a running leg needs the Operator like a failure does.
        else if (command.State is RobotCommandStates.Failed or RobotCommandStates.Cancelled)
            tour.RequireAssistance(TourRuntime.NavigationFailed, now);
    }

    private static string EventType(string phase) => phase switch
    {
        CommandResultPhases.Accepted => TourLifecycleEvents.LegAccepted,
        CommandResultPhases.Rejected => TourLifecycleEvents.LegRejected,
        _ => TourLifecycleEvents.LegTerminal
    };

    private static string Content(ReportCommandResultCommand result) => string.Join('|', result.Phase, result.Outcome, result.Reason,
        result.ReportedAt.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture));

    private static string? Stored(TourEvent recorded)
    {
        using var json = JsonDocument.Parse(recorded.DataJson!);
        return json.RootElement.GetProperty("result").GetString();
    }

    private static ConflictException NotAllowed() =>
        new("Trạng thái lệnh không cho phép kết quả này.", "RESULT_PHASE_NOT_ALLOWED");
}
