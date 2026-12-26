using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Flows;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;

/// <summary>
/// Delivers the robot's one current command (ADR-0042 §1, §3): the first flow with something to say answers the poll.
/// Movement is bound to telemetry: only the stream the backend currently hears gets any.
/// </summary>
public sealed class PollRobotCommandCommandHandler(IRouteRevisionRepository revisions, RobotCommandFlows flows,
    IRobotCommandPollTracker polls, IFleetTelemetryStore telemetry, FleetCommandSettings settings, TimeProvider clock)
    : IRequestHandler<PollRobotCommandCommand, RobotCommandPollResult>
{
    public async Task<RobotCommandPollResult> Handle(PollRobotCommandCommand poll, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var robot = await revisions.FindPhysicalRobotAsync(poll.RobotCode, ct);
        if (robot is not null)
        {
            // ADR-0092 start gate: the FleetRobot scheme has verified the robot's current key, so this poll proves it online.
            polls.Record(robot.Id, now);
            foreach (var flow in flows.Configuration)
                if (await flow.PollAsync(robot, poll.StreamId, now, ct) is { } answer) return answer;
        }

        var snapshot = RobotTelemetry.Latest(telemetry, poll.RobotCode);
        if (snapshot is null || snapshot.Report.StreamId != poll.StreamId || now - snapshot.ReceivedAt > settings.MaxTelemetryAge)
            throw new ConflictException("Stream này không phải stream telemetry hiện tại của robot.", "STREAM_NOT_CURRENT");

        if (robot is not null)
            foreach (var flow in flows.Movement)
                if (await flow.PollAsync(robot, snapshot.Report, now, ct) is { } answer) return answer;
        return new(null);
    }
}
