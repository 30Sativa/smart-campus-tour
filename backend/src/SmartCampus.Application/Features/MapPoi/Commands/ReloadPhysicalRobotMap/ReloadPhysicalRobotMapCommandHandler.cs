using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ReloadPhysicalRobotMapCommandHandler(IRobotMapAssignmentManager manager)
    : IRequestHandler<ReloadPhysicalRobotMapCommand, RobotMapReloadResult>
{
    public async Task<RobotMapReloadResult> Handle(ReloadPhysicalRobotMapCommand command, CancellationToken ct) =>
        new(await manager.ReloadAssignedMapAsync(command.RobotId, command.ActorUserId, ct));
}
