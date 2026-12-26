using SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>Takes a physical robot out of use and back, or renames it, each in one transaction with its own commit.</summary>
public interface IRobotLifecycleManager
{
    Task<RobotLifecycleResult> DeactivateAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, string reason, CancellationToken cancellationToken);
    Task<RobotLifecycleResult> ActivateAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, CancellationToken cancellationToken);
    /// <summary>Saves a new display name with its audit; a name equal to the current one writes nothing.</summary>
    Task<RobotRenameResult> RenameAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, string displayName, CancellationToken cancellationToken);
    Task<IReadOnlyList<RobotAffectedTour>> ListAffectedToursAsync(Guid robotId, Guid? mapVersionId, CancellationToken cancellationToken);
}
