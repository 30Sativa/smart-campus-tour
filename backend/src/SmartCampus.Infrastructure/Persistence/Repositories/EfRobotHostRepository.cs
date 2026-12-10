using System.Data;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfRobotHostRepository(ApplicationDbContext db) : IRobotHostRepository
{
    public async Task RecordAsync(
        string robotCode,
        NormalizedRobotHostIdentity identity,
        DateTimeOffset seenAt,
        string source,
        Func<Robot, IReadOnlyList<Robot>, RobotHostChangePlan> planChanges,
        CancellationToken cancellationToken)
    {
        // Fast lock-free check: on steady-state 1 Hz Fleet Sync ticks where host identity has not
        // changed and no other robot holds this hostId unmoved, avoid starting a transaction,
        // taking an app lock, or updating dbo.Robots (which would bump Robot.RowVersion every second).
        var initialRobot = await db.Robots.AsNoTracking()
            .SingleOrDefaultAsync(r => r.RobotCode == robotCode, cancellationToken);
        if (initialRobot is null)
            return;

        IReadOnlyList<Robot> initialOthers = identity.HostId is null
            ? []
            : await db.Robots.AsNoTracking()
                .Where(r => r.Id != initialRobot.Id && r.LastHostId == identity.HostId)
                .ToArrayAsync(cancellationToken);

        if (!planChanges(initialRobot, initialOthers).HasChanges)
            return;

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);

        var lockResource = identity.HostId is not null
            ? $"robot-host:{identity.HostId}"
            : $"robot-host-code:{robotCode}";
        await SqlAppLock.AcquireAsync(db, lockResource, 51302, "Could not acquire robot host identity lock.", cancellationToken);

        var robot = await db.Robots.AsNoTracking()
            .SingleOrDefaultAsync(r => r.RobotCode == robotCode, cancellationToken);
        if (robot is null)
        {
            await tx.CommitAsync(cancellationToken);
            return;
        }

        IReadOnlyList<Robot> others = identity.HostId is null
            ? []
            : await db.Robots.AsNoTracking()
                .Where(r => r.Id != robot.Id && r.LastHostId == identity.HostId)
                .ToArrayAsync(cancellationToken);

        var plan = planChanges(robot, others);
        if (!plan.HasChanges)
        {
            await tx.CommitAsync(cancellationToken);
            return;
        }

        if (plan.ReportingRobot is { } reporting)
        {
            if (reporting.ClearHostMoved)
            {
                await db.Robots
                    .Where(r => r.Id == reporting.RobotId)
                    .ExecuteUpdateAsync(update => update
                        .SetProperty(r => r.LastHostId, reporting.LastHostId)
                        .SetProperty(r => r.LastHostname, reporting.LastHostname)
                        .SetProperty(r => r.HostSeenAt, (DateTimeOffset?)reporting.HostSeenAt)
                        .SetProperty(r => r.HostMovedToRobotId, (Guid?)null)
                        .SetProperty(r => r.HostMovedAt, (DateTimeOffset?)null),
                        cancellationToken);
            }
            else
            {
                await db.Robots
                    .Where(r => r.Id == reporting.RobotId)
                    .ExecuteUpdateAsync(update => update
                        .SetProperty(r => r.LastHostId, reporting.LastHostId)
                        .SetProperty(r => r.LastHostname, reporting.LastHostname)
                        .SetProperty(r => r.HostSeenAt, (DateTimeOffset?)reporting.HostSeenAt),
                        cancellationToken);
            }
        }

        foreach (var moved in plan.MovedRobots)
        {
            await db.Robots
                .Where(r => r.Id == moved.RobotId)
                .ExecuteUpdateAsync(update => update
                    .SetProperty(r => r.HostMovedToRobotId, (Guid?)moved.MovedToRobotId)
                    .SetProperty(r => r.HostMovedAt, (DateTimeOffset?)moved.MovedAt),
                    cancellationToken);
        }

        if (plan.AuditLogs.Count > 0)
        {
            db.AuditLogs.AddRange(plan.AuditLogs);
            await db.SaveChangesAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
    }
}
