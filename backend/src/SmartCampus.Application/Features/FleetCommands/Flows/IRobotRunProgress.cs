using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// A run outside a Tour that a robot drives by GoTo commands (a POI check, a route test). <see cref="RunCommandFlow{TRun}"/>
/// owns the commands; this says what each step means for the run. The caller holds the command's update lock.
/// </summary>
public interface IRobotRunProgress
{
    /// <summary>The <see cref="RobotCommandPurposes"/> value of the run's commands.</summary>
    string Purpose { get; }

    /// <summary>The robot took the pending GoTo.</summary>
    Task OnDeliveredAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct);

    /// <summary>The GoTo closed EXPIRED or FAILED without an answer; its ReasonCode says which timeout.</summary>
    Task OnTimedOutAsync(RobotCommand goTo, DateTimeOffset now, CancellationToken ct);

    /// <summary>The robot's answer closed the GoTo: ARRIVED, FAILED, CANCELLED or REJECTED.</summary>
    Task OnFinishedAsync(RobotCommand goTo, CommandArrivedPose? pose, DateTimeOffset now, CancellationToken ct);
}
