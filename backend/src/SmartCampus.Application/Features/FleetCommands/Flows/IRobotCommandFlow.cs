using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// One family of robot commands (ADR-0042, ADR-0090, ADR-0092, ADR-0095, ADR-0098): what its result and its timeout do. Every
/// call runs inside the Tour command transaction; the flow takes its own locks, the command's last, and reads the clock after them.
/// </summary>
public interface IRobotCommandFlow
{
    /// <summary>Records one robot result; an exact repeat changes nothing and is acknowledged as a duplicate.</summary>
    /// <param name="known">The command as read without a lock: it only names the locks to take.</param>
    Task<CommandResultAck> ReportAsync(RobotCommand known, ReportCommandResultCommand result, CancellationToken ct);

    /// <summary>Closes the command if the clock or the telemetry stream says so; false when there is nothing to do.</summary>
    Task<bool> SweepAsync(RobotCommand known, CancellationToken ct);
}
