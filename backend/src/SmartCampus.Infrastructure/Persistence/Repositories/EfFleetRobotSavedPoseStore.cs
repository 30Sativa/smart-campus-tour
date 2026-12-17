using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfFleetRobotSavedPoseStore(ApplicationDbContext db) : IFleetRobotSavedPoseStore
{
    public async Task<bool> TrySyncAsync(string robotCode, FleetSavedPose pose, CancellationToken cancellationToken)
    {
        var json = RobotSavedPose.Serialize(pose);
        if (json.Length > RobotSavedPose.MaximumJsonLength)
            return false;
        // Only a pose on the assigned map, and only a newer one: a stale report never overwrites a newer pose.
        var updated = await db.Robots
            .Where(r => r.RobotCode == robotCode && r.SourceType == "PHYSICAL" && r.AssignedMapVersionId == pose.MapVersionId &&
                (r.LastSavedPoseAt == null || r.LastSavedPoseAt < pose.SavedAt))
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.LastSavedPoseJson, json)
                .SetProperty(r => r.LastSavedPoseAt, (DateTimeOffset?)pose.SavedAt), cancellationToken);
        return updated > 0;
    }
}
