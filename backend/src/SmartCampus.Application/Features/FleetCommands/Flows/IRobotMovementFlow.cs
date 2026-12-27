using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>GoTo and its Cancel. Poll asks them only on the stream the backend currently hears.</summary>
public interface IRobotMovementFlow : IRobotCommandFlow
{
    /// <summary>The answer of this poll; null to ask the next flow, an empty result to send the robot nothing.</summary>
    /// <param name="report">The report that passed the stream check, so its stream is the polling one.</param>
    Task<RobotCommandPollResult?> PollAsync(Robot robot, FleetTelemetryReport report, DateTimeOffset now, CancellationToken ct);
}
