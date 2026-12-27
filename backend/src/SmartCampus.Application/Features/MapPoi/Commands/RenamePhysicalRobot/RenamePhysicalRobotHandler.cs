using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;

/// <summary>
/// The name is display only, so a robot in a running Tour, out of use or held for inspection can be renamed; nothing about
/// dispatch, readiness or Fleet Sync reads it.
/// </summary>
public sealed class RenamePhysicalRobotHandler(IRobotLifecycleManager manager)
    : IRequestHandler<RenamePhysicalRobotCommand, RobotRenameResult>
{
    public Task<RobotRenameResult> Handle(RenamePhysicalRobotCommand command, CancellationToken ct) =>
        manager.RenameAsync(command.RobotId, command.ActorUserId, command.Request.RequestId,
            command.Request.ExpectedConfigVersion, command.Request.DisplayName.Trim(), ct);
}
