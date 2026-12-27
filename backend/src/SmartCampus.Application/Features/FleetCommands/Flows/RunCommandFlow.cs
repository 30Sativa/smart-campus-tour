using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// GoTo and Cancel-by-target of a run outside a Tour (ADR-0095 POI check, ADR-0098 route test): no Tour, no LegId, no
/// <c>FleetCommands:Enabled</c>. A delivered GoTo that times out closes FAILED, never UNKNOWN, and a Cancel by targetCommandId
/// is queued, so the robot is free for the next run. What each step means for the run is <typeparamref name="TRun"/>'s.
/// </summary>
public sealed class RunCommandFlow<TRun>(TRun run, IRobotCommandRepository robotCommands, IPhysicalRobotRepository robots,
    IRouteRevisionRepository revisions, IFleetTelemetryStore telemetry, IRobotCommandPollTracker polls,
    FleetCommandSettings settings, TimeProvider clock) : IRobotMovementFlow
    where TRun : IRobotRunProgress
{
    public async Task<RobotCommandPollResult?> PollAsync(Robot robot, FleetTelemetryReport report, DateTimeOffset now, CancellationToken ct)
    {
        // A Cancel goes first, also one whose GoTo has already closed.
        if (await robotCommands.FindOpenCancelAsync(robot.Id, run.Purpose, ct) is not null &&
            await robotCommands.LockOpenCancelAsync(robot.Id, run.Purpose, ct) is { } oldest && Deliver(oldest, report.StreamId, now))
            return new(oldest);

        if (await robotCommands.FindOpenGoToAsync(robot.Id, run.Purpose, ct) is null ||
            await robotCommands.LockOpenGoToAsync(robot.Id, run.Purpose, ct) is not { } goTo) return null;
        var cancel = await robotCommands.LockOpenCancelOfAsync(goTo.Id, ct);
        if (RobotCommandTimeouts.Decide(goTo, report.StreamId, now, settings) is { } timeout)
            cancel = await TimeOutAsync(goTo, cancel, timeout, now, ct);
        if (cancel is not null && Deliver(cancel, report.StreamId, now)) return new(cancel);
        if (!goTo.IsOpen || goTo.State == RobotCommandStates.Unknown) return new(null);

        if (goTo.State == RobotCommandStates.Pending)
        {
            if (!robot.NavActive || !RobotReadiness.CanTake(report, goTo)) return new(null);
            goTo.Deliver(report.StreamId, now);
            await run.OnDeliveredAsync(goTo, now, ct);
        }
        return new(goTo);
    }

    public async Task<CommandResultAck> ReportAsync(RobotCommand known, ReportCommandResultCommand result, CancellationToken ct)
    {
        await robots.LockPhysicalRobotAsync(known.RobotId, ct);
        var command = await robotCommands.LockAsync(known.Id, ct) ?? throw RobotCommandResults.NotFound();
        if (RobotCommandResults.CheckOutsideTour(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        if (command.Kind == RobotCommandKinds.Cancel)
        {
            // Accepted or not, an answered Cancel has nothing left to do; only a refusal is worth keeping as REJECTED.
            if (result.Phase == CommandResultPhases.Rejected && command.State == RobotCommandStates.Delivered) command.Reject(now, result.Reason);
            else if (command.IsOpen) command.CloseCancel(now);
            return RobotCommandResults.Recorded(command);
        }
        if (!command.IsOpen && result.Phase == CommandResultPhases.Terminal) return RobotCommandResults.Duplicate(command);

        var wasUnknown = command.State == RobotCommandStates.Unknown;
        RobotCommandResults.Apply(command, result, now);
        if (!command.IsOpen && !wasUnknown)
        {
            if (await robotCommands.LockOpenCancelOfAsync(command.Id, ct) is { } cancel) cancel.CloseCancel(now);
            await run.OnFinishedAsync(command, result.ArrivedPose, now, ct);
        }
        return RobotCommandResults.Recorded(command);
    }

    public async Task<bool> SweepAsync(RobotCommand known, CancellationToken ct)
    {
        await robots.LockPhysicalRobotAsync(known.RobotId, ct);
        if (await robotCommands.LockAsync(known.Id, ct) is not { } command) return false;
        var now = clock.GetUtcNow();
        var snapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(command.RobotId, ct));
        if ((RobotCommandTimeouts.Decide(command, snapshot?.Report.StreamId, now, settings) ??
             RobotCommandTimeouts.Disconnected(command, polls.LastPollAt(command.RobotId), now)) is not { } timeout)
            return false;
        if (command.Kind == RobotCommandKinds.Cancel) command.MarkUnknown(now, timeout.Reason);
        else await TimeOutAsync(command, await robotCommands.LockOpenCancelOfAsync(command.Id, ct), timeout, now, ct);
        return true;
    }

    /// <summary>Closes the GoTo and its run; a delivered one gets a Cancel. Returns the GoTo's Cancel, if it has one.</summary>
    private async Task<RobotCommand?> TimeOutAsync(RobotCommand goTo, RobotCommand? cancel, RobotCommandTimeout timeout,
        DateTimeOffset now, CancellationToken ct)
    {
        timeout.Close(goTo, now);
        if (goTo.State == RobotCommandStates.Failed && cancel is null)
        {
            cancel = RobotCommand.CancelOf(goTo, now, null);
            robotCommands.Add(cancel);
        }
        await run.OnTimedOutAsync(goTo, now, ct);
        return cancel;
    }

    /// <summary>False when the Cancel has just closed: a new stream never receives what an earlier one took.</summary>
    private bool Deliver(RobotCommand cancel, Guid streamId, DateTimeOffset now)
    {
        if (RobotCommandTimeouts.Decide(cancel, streamId, now, settings) is { } timeout) cancel.MarkUnknown(now, timeout.Reason);
        if (cancel.State == RobotCommandStates.Pending) cancel.Deliver(streamId, now);
        return cancel.IsOpen;
    }
}
