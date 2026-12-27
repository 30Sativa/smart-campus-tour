using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// LoadMap (ADR-0090). It must reach a robot that has no valid map or accepted telemetry yet: a fresh MiniPC, or a robot
/// whose Fleet Sync is refused with MAP_CONTEXT_MISMATCH after a new assignment.
/// </summary>
public sealed class LoadMapCommandFlow(IRobotCommandRepository robotCommands, MappingSessionLifecycle mapping,
    FleetCommandSettings settings, TimeProvider clock) : IRobotConfigurationFlow
{
    public async Task<RobotCommandPollResult?> PollAsync(Robot robot, Guid streamId, DateTimeOffset now, CancellationToken ct)
    {
        if (await robotCommands.FindOpenLoadMapAsync(robot.Id, ct) is not { } open) return null;
        // ADR-0092 decision 2: no LoadMap reaches a robot that is scanning, EXCEPT the auto-unload LoadMap(null) queued at
        // the start of a rescan that still waits for it (StartCommandId == null, Rule A2).
        if (await mapping.FindActiveForRobotAsync(robot.Id, ct) is { } scan && !(open.MapVersionId is null && scan.StartCommandId is null))
            return null;
        if (await robotCommands.LockOpenLoadMapAsync(robot.Id, ct) is not { } command) return null;

        if (await TimeOutAsync(command, now, ct)) return new(null);
        if (command.State == RobotCommandStates.Pending) command.Deliver(streamId, now);
        return new(command.DeliveredStreamId == streamId ? command : null);
    }

    public async Task<CommandResultAck> ReportAsync(RobotCommand known, ReportCommandResultCommand result, CancellationToken ct)
    {
        // The end of an unload may start a rescan, which needs the robot: lock it before the command, as mapping does.
        var isUnload = known.MapVersionId is null;
        if (isUnload) await mapping.LockRobotAsync(known.RobotId, ct);
        var command = await robotCommands.LockAsync(known.Id, ct) ?? throw RobotCommandResults.NotFound();
        if (RobotCommandResults.CheckOutsideTour(command, result) is { } repeat) return repeat;
        if (command.IsOpen && result is { Phase: CommandResultPhases.Terminal, Outcome: RobotCommandStates.Arrived })
            RequireSamePackage(command, result.MapLoad);

        var now = clock.GetUtcNow();
        RobotCommandResults.Apply(command, result, now);
        if (command.IsOpen) return RobotCommandResults.Recorded(command);

        if (command.State == RobotCommandStates.Arrived)
            await robotCommands.RecordMapLoadSuccessAsync(command.RobotId, command.MapVersionId, command.PackageSha256, now, ct);
        else if (command.State is RobotCommandStates.Rejected or RobotCommandStates.Failed)
            await robotCommands.RecordMapLoadFailureAsync(command.RobotId,
                result.Reason ?? (command.State == RobotCommandStates.Rejected ? "REJECTED" : "LOAD_FAILED"), now, ct);
        // An unload has ended, however it went: the rescan waiting for it may start.
        if (isUnload) await mapping.EnsureStartAfterUnloadAsync(command.RobotId, now, ct);
        return RobotCommandResults.Recorded(command);
    }

    public async Task<bool> SweepAsync(RobotCommand known, CancellationToken ct) =>
        await robotCommands.LockAsync(known.Id, ct) is { } command && await TimeOutAsync(command, clock.GetUtcNow(), ct);

    private async Task<bool> TimeOutAsync(RobotCommand command, DateTimeOffset now, CancellationToken ct)
    {
        if (RobotCommandTimeouts.Decide(command, null, now, settings) is not { } timeout) return false;
        timeout.Close(command, now);
        await robotCommands.RecordMapLoadFailureAsync(command.RobotId, timeout.Reason, now, ct);
        return true;
    }

    private static void RequireSamePackage(RobotCommand command, MapLoadResultPayload? loaded)
    {
        if (loaded is null || command.MapVersionId is not { } expectedMapId) return;
        if (loaded.MapVersionId is { } actualMapId && actualMapId != expectedMapId)
            throw new ConflictException("mapVersionId trong kết quả không khớp lệnh.", "RESULT_CONFLICT");
        if (!string.IsNullOrWhiteSpace(loaded.PackageSha256) && command.PackageSha256 is not null &&
            !string.Equals(loaded.PackageSha256.Trim(), Convert.ToHexStringLower(command.PackageSha256), StringComparison.OrdinalIgnoreCase))
            throw new ConflictException("packageSha256 trong kết quả không khớp lệnh.", "RESULT_CONFLICT");
    }
}
