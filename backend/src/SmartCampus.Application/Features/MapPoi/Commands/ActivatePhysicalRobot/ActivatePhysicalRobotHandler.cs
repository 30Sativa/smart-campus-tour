using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ActivatePhysicalRobot;

public sealed class ActivatePhysicalRobotHandler(IRobotLifecycleManager manager)
    : IRequestHandler<ActivatePhysicalRobotCommand, RobotLifecycleResult>
{
    public Task<RobotLifecycleResult> Handle(ActivatePhysicalRobotCommand command, CancellationToken ct) =>
        manager.ActivateAsync(command.RobotId, command.ActorUserId, command.Request.RequestId,
            command.Request.ExpectedConfigVersion, ct);
}
