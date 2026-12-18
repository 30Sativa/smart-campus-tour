using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class DeactivatePhysicalRobotHandler(IRobotLifecycleManager manager)
    : IRequestHandler<DeactivatePhysicalRobotCommand, RobotLifecycleResult>
{
    public Task<RobotLifecycleResult> Handle(DeactivatePhysicalRobotCommand command, CancellationToken ct) =>
        manager.DeactivateAsync(command.RobotId, command.ActorUserId, command.Request.RequestId,
            command.Request.ExpectedConfigVersion, command.Request.Reason.Trim(), ct);
}
