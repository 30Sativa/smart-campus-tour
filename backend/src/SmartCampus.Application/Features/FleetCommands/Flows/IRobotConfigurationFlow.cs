using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// Commands that set the robot up rather than move it along a leg. Poll asks them before the stream check, because a robot
/// without a map or Nav2 has no accepted telemetry yet, and whatever <c>FleetCommands:Enabled</c> says.
/// </summary>
public interface IRobotConfigurationFlow : IRobotCommandFlow
{
    /// <summary>The answer of this poll; null to ask the next flow, an empty result to send the robot nothing.</summary>
    Task<RobotCommandPollResult?> PollAsync(Robot robot, Guid streamId, DateTimeOffset now, CancellationToken ct);
}
