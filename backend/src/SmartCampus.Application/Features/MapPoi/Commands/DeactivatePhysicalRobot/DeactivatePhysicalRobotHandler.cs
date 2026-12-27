using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeactivatePhysicalRobot;

public sealed class DeactivatePhysicalRobotHandler(IRobotLifecycleManager manager)
    : IRequestHandler<DeactivatePhysicalRobotCommand, RobotLifecycleResult>
{
    public Task<RobotLifecycleResult> Handle(DeactivatePhysicalRobotCommand command, CancellationToken ct) =>
        manager.DeactivateAsync(command.RobotId, command.ActorUserId, command.Request.RequestId,
            command.Request.ExpectedConfigVersion, command.Request.Reason.Trim(), ct);
}
