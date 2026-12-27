using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// StartMapping/StopMapping (ADR-0092). Lock order as every mapping writer: robot, session, command. What a command means
/// for its session is <see cref="MappingSessionLifecycle"/>'s.
/// </summary>
public sealed class MappingCommandFlow(MappingSessionLifecycle mapping, IRobotCommandRepository robotCommands,
    FleetCommandSettings settings, TimeProvider clock) : IRobotConfigurationFlow
{
    public async Task<RobotCommandPollResult?> PollAsync(Robot robot, Guid streamId, DateTimeOffset now, CancellationToken ct)
    {
        // Rule A2 (ADR-0099): a RUNNING scan waiting for its auto-unload (StartCommandId == null) moves on to StartMapping
        // once the unload closes or after 60 s.
        if (await mapping.FindActiveForRobotAsync(robot.Id, ct) is { State: MappingSessionStates.Running, StartCommandId: null })
        {
            await mapping.LockRobotAsync(robot.Id, ct);
            await mapping.EnsureStartAfterUnloadAsync(robot.Id, now, ct);
        }

        if (!await mapping.HasOpenCommandAsync(robot.Id, ct)) return null;
        await mapping.LockRobotAsync(robot.Id, ct);
        if (await mapping.LockOpenCommandAsync(robot.Id, ct) is not { } command) return null;

        if (RobotCommandTimeouts.Decide(command, null, now, settings) is not null)
        {
            await mapping.OnTimeoutAsync(command, now, ct);
            return new(null);
        }
        if (MappingSessionLifecycle.StartLost(command, streamId, now))
        {
            await mapping.OnStartLostAsync(command, now, ct);
            return new(null);
        }
        if (command.State == RobotCommandStates.Pending) command.Deliver(streamId, now);
        else if (command.DeliveredStreamId != streamId) return new(null);
        return new(command, await mapping.WireAsync(command, ct));
    }

    public async Task<CommandResultAck> ReportAsync(RobotCommand known, ReportCommandResultCommand result, CancellationToken ct)
    {
        await mapping.LockRobotAsync(known.RobotId, ct);
        var command = await robotCommands.LockAsync(known.Id, ct) ?? throw RobotCommandResults.NotFound();
        if (RobotCommandResults.CheckOutsideTour(command, result) is { } repeat) return repeat;

        var now = clock.GetUtcNow();
        RobotCommandResults.Apply(command, result, now);
        await mapping.OnResultAsync(command, result.MapLoad?.PackageSha256, now, ct);
        return RobotCommandResults.Recorded(command);
    }

    public async Task<bool> SweepAsync(RobotCommand known, CancellationToken ct)
    {
        await mapping.LockRobotAsync(known.RobotId, ct);
        if (await robotCommands.LockAsync(known.Id, ct) is not { } command) return false;
        var now = clock.GetUtcNow();
        if (RobotCommandTimeouts.Decide(command, null, now, settings) is null) return false;
        await mapping.OnTimeoutAsync(command, now, ct);
        return true;
    }
}
