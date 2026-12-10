using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfFleetRobotNavStateStore(ApplicationDbContext db) : IFleetRobotNavStateStore
{
    public async Task<(Guid RobotId, bool Changed)?> TrySyncNavActiveAsync(
        string robotCode,
        bool navActive,
        DateTimeOffset changedAt,
        CancellationToken cancellationToken)
    {
        var current = await db.Robots.AsNoTracking()
            .Where(r => r.RobotCode == robotCode && r.SourceType == "PHYSICAL")
            .Select(r => new { r.Id, r.NavActive })
            .SingleOrDefaultAsync(cancellationToken);
        if (current is null)
            return null;
        if (current.NavActive == navActive)
            return (current.Id, false);

        var updated = await db.Robots
            .Where(r => r.Id == current.Id && r.NavActive != navActive)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.NavActive, navActive)
                .SetProperty(r => r.NavChangedAt, changedAt), cancellationToken);
        return (current.Id, updated > 0);
    }
}
