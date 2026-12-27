using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReloadPhysicalRobotMap;

public sealed class ReloadPhysicalRobotMapCommandHandler(IRobotMapAssignmentManager manager)
    : IRequestHandler<ReloadPhysicalRobotMapCommand, RobotMapReloadResult>
{
    public async Task<RobotMapReloadResult> Handle(ReloadPhysicalRobotMapCommand command, CancellationToken ct) =>
        new(await manager.ReloadAssignedMapAsync(command.RobotId, command.ActorUserId, ct));
}
