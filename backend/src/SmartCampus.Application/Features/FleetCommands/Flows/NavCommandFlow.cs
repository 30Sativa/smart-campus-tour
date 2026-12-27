using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// StartNav/StopNav (ADR-0094) and SetInitialPose. Lock order: robot, command. A lost or refused SetInitialPose says nothing
/// about Nav2 itself, so it never leaves a navigation error on the robot.
/// </summary>
public sealed class NavCommandFlow(IPhysicalRobotRepository robots, IRobotCommandRepository robotCommands,
    ITechnicalNavAndPoiCheckNotifier notifier, FleetCommandSettings settings, TimeProvider clock) : IRobotConfigurationFlow
{
    private const string TimeoutMessage = "Quá thời gian chờ phản hồi lệnh dẫn đường.";

    public async Task<RobotCommandPollResult?> PollAsync(Robot robot, Guid streamId, DateTimeOffset now, CancellationToken ct)
    {
        if (await robotCommands.FindOpenNavAsync(robot.Id, ct) is null) return null;
        var locked = await robots.LockPhysicalRobotAsync(robot.Id, ct);
        if (await robotCommands.LockOpenNavAsync(robot.Id, ct) is not { } command) return null;

        if (TimeOut(locked, command, now)) return new(null);
        if (command.State == RobotCommandStates.Pending) command.Deliver(streamId, now);
        // ADR-0094 update 2026-12-20: fleet_service restarts the bridge (map loaded, mode change) and a bridge rotates its
        // stream; a StartNav/StopNav delivered to the old stream would otherwise wait out its whole answer window while Nav2
        // is already up. Both are idempotent on the robot (`robot nav-control` answers NAV_STATE at once), and the same
        // bridge ignores a command id it has already seen.
        else if (RobotCommandKinds.IsNav(command.Kind) && command.DeliveredStreamId != streamId) command.Redeliver(streamId);
        return new(command.DeliveredStreamId == streamId ? command : null);
    }

    public async Task<CommandResultAck> ReportAsync(RobotCommand known, ReportCommandResultCommand result, CancellationToken ct)
    {
        var robot = await robots.LockPhysicalRobotAsync(known.RobotId, ct) ?? throw new NotFoundException("Physical robot", known.RobotId);
        var command = await robotCommands.LockAsync(known.Id, ct) ?? throw RobotCommandResults.NotFound();
        if (RobotCommandResults.CheckOutsideTour(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        RobotCommandResults.Apply(command, result, now);
        if (command.IsOpen) return RobotCommandResults.Recorded(command);

        if (command.Kind == RobotCommandKinds.SetInitialPose)
        {
            if (command.State == RobotCommandStates.Arrived) robot.LastInitialPoseAt = now;
            return RobotCommandResults.Recorded(command);
        }
        var starting = command.Kind == RobotCommandKinds.StartNav;
        if (command.State == RobotCommandStates.Arrived)
            robot.NavChanged(result.MapLoad?.NavActive ?? starting, now);
        else if (command.State == RobotCommandStates.Rejected)
            robot.NavFailed(result.Reason ?? "REJECTED", result.MapLoad?.LogTail, now);
        else
            robot.NavFailed(result.Reason ?? (starting ? "NAV_START_FAILED" : "NAV_STOP_FAILED"), result.MapLoad?.LogTail, now,
                result.MapLoad?.NavActive);
        notifier.RobotNavUpdated(robot.Id, robot.NavActive, null);
        return RobotCommandResults.Recorded(command);
    }

    public async Task<bool> SweepAsync(RobotCommand known, CancellationToken ct)
    {
        var robot = await robots.LockPhysicalRobotAsync(known.RobotId, ct);
        return await robotCommands.LockAsync(known.Id, ct) is { } command && TimeOut(robot, command, clock.GetUtcNow());
    }

    private bool TimeOut(Robot? robot, RobotCommand command, DateTimeOffset now)
    {
        if (RobotCommandTimeouts.Decide(command, null, now, settings) is not { } timeout) return false;
        timeout.Close(command, now);
        if (robot is not null && command.Kind != RobotCommandKinds.SetInitialPose)
        {
            robot.NavFailed(timeout.Reason, TimeoutMessage, now);
            notifier.RobotNavUpdated(robot.Id, robot.NavActive, null);
        }
        return true;
    }
}
