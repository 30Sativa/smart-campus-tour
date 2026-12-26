using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public interface IRobotMapAssignmentManager
{
    Task<RobotMapAssignmentView> ChangeAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, Guid? mapVersionId, CancellationToken cancellationToken);

    Task<Guid> ReloadAssignedMapAsync(Guid robotId, Guid actorUserId, CancellationToken cancellationToken);
}
