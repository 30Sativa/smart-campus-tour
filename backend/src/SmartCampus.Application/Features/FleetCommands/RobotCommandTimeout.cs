using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands;

/// <summary>What the clock or the telemetry stream says must happen to an open command; null for nothing yet.</summary>
public sealed record RobotCommandTimeout(string State, string Reason)
{
    /// <summary>
    /// Closes a command outside a Tour: EXPIRED when the robot never received it, otherwise FAILED. Only a Tour command is
    /// kept UNKNOWN (<see cref="Flows.TourCommandFlow"/>).
    /// </summary>
    public void Close(RobotCommand command, DateTimeOffset now)
    {
        if (State == RobotCommandStates.Expired) command.Expire(now, Reason);
        else command.Finish(RobotCommandStates.Failed, now, Reason);
    }
}
