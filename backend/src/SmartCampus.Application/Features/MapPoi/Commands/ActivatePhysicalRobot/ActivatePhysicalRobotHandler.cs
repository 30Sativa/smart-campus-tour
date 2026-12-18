using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ActivatePhysicalRobotHandler(IRobotLifecycleManager manager)
    : IRequestHandler<ActivatePhysicalRobotCommand, RobotLifecycleResult>
{
    public Task<RobotLifecycleResult> Handle(ActivatePhysicalRobotCommand command, CancellationToken ct) =>
        manager.ActivateAsync(command.RobotId, command.ActorUserId, command.Request.RequestId,
            command.Request.ExpectedConfigVersion, ct);
}
