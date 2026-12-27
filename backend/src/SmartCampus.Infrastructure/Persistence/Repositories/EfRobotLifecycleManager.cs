using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfRobotLifecycleManager(ApplicationDbContext db, TimeProvider clock) : IRobotLifecycleManager
{
    private const string Deactivated = "ROBOT_DEACTIVATED";
    private const string Activated = "ROBOT_ACTIVATED";
    private const string MapCleared = "ROBOT_MAP_CLEARED";
    private const string Renamed = "PHYSICAL_ROBOT_RENAMED";

    public async Task<RobotLifecycleResult> DeactivateAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, string reason, CancellationToken cancellationToken)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        var robot = await LoadAsync(robotId, actorUserId, requestId, cancellationToken, lockRobot: true);
        if (await ReplayAsync(robot, actorUserId, requestId, Deactivated, cancellationToken) is { } replay) return replay;
        // Before the version check: a running Tour is the reason to show, not a stale version.
        await RobotRunningTour.EnsureNoneAsync(db, robot.Id, robot.RobotCode, RobotRunningTour.Deactivate, cancellationToken);
        if (robot.ConfigVersion != expectedConfigVersion) throw Stale();
        if (robot.IsDeactivated) throw new ConflictException($"Robot {robot.RobotCode} đã ngừng sử dụng rồi.", "ROBOT_ALREADY_DEACTIVATED");

        var now = clock.GetUtcNow();
        var changed = await db.Robots.Where(r => r.Id == robot.Id && r.ConfigVersion == expectedConfigVersion && r.DeactivatedAt == null)
            .ExecuteUpdateAsync(update => update
                .SetProperty(r => r.ConfigVersion, r => r.ConfigVersion + 1)
                .SetProperty(r => r.DeactivatedAt, (DateTimeOffset?)now)
                .SetProperty(r => r.DeactivatedByUserId, (Guid?)actorUserId)
                .SetProperty(r => r.DeactivationReason, reason)
                .SetProperty(r => r.AssignedMapVersionId, (Guid?)null)
                .SetProperty(r => r.AssignedAreaKey, (string?)null)
                .SetProperty(r => r.MapAssignedAt, (DateTimeOffset?)null)
                .SetProperty(r => r.MapAssignedByUserId, (Guid?)null), cancellationToken);
        if (changed != 1) throw Stale();

        if (robot.CredentialHash is not null)
        {
            await EfPhysicalRobotCredentialManager.RevokeAsync(db.Robots.Where(r => r.Id == robot.Id && r.CredentialHash != null), now, actorUserId, cancellationToken);
            db.AuditLogs.Add(EfPhysicalRobotCredentialManager.RevokedAudit(robot.Id, robot.RobotCode, robot.CredentialHint, requestId, actorUserId, reason, "WEB", now));
        }
        if (robot.AssignedMapVersionId is not null)
            db.AuditLogs.Add(new AuditLog
            {
                ActorUserId = actorUserId, RobotId = robot.Id, CorrelationId = requestId,
                Action = MapCleared, EntityType = "Robot", EntityId = robot.Id.ToString("D"), ResultCode = "SUCCESS",
                DataJson = JsonSerializer.Serialize(new { robotCode = robot.RobotCode, oldMapVersionId = robot.AssignedMapVersionId,
                    oldMapKey = robot.AssignedMapVersion?.MapKey, oldFrameId = robot.AssignedMapVersion?.FrameId,
                    requestedMapVersionId = (Guid?)null, newMapVersionId = (Guid?)null }),
                OccurredAt = now
            });
        var affected = await RobotTourImpact.ListAsync(db, robot.Id, null, cancellationToken);
        db.AuditLogs.Add(Audit(Deactivated, robot, actorUserId, requestId, now, new { robotCode = robot.RobotCode, reason, affectedTourIds = affected.Select(tour => tour.TourId) }));
        await db.SaveChangesAsync(cancellationToken);
        var configVersion = await CurrentConfigVersionAsync(robot.Id, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new(robot.Id, robot.RobotCode, now, reason, configVersion, affected);
    }

    public async Task<RobotLifecycleResult> ActivateAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, CancellationToken cancellationToken)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        var robot = await LoadAsync(robotId, actorUserId, requestId, cancellationToken);
        if (await ReplayAsync(robot, actorUserId, requestId, Activated, cancellationToken) is { } replay) return replay;
        if (robot.ConfigVersion != expectedConfigVersion) throw Stale();
        if (!robot.IsDeactivated) throw new ConflictException($"Robot {robot.RobotCode} đang được sử dụng.", "ROBOT_NOT_DEACTIVATED");

        var now = clock.GetUtcNow();
        var changed = await db.Robots.Where(r => r.Id == robot.Id && r.ConfigVersion == expectedConfigVersion)
            .ExecuteUpdateAsync(update => update
                .SetProperty(r => r.ConfigVersion, r => r.ConfigVersion + 1)
                .SetProperty(r => r.DeactivatedAt, (DateTimeOffset?)null)
                .SetProperty(r => r.DeactivatedByUserId, (Guid?)null)
                .SetProperty(r => r.DeactivationReason, (string?)null), cancellationToken);
        if (changed != 1) throw Stale();
        db.AuditLogs.Add(Audit(Activated, robot, actorUserId, requestId, now, new { robotCode = robot.RobotCode, previousReason = robot.DeactivationReason }));
        await db.SaveChangesAsync(cancellationToken);
        var configVersion = await CurrentConfigVersionAsync(robot.Id, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new(robot.Id, robot.RobotCode, null, null, configVersion, []);
    }

    public async Task<RobotRenameResult> RenameAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, string displayName, CancellationToken cancellationToken)
    {
        // Read committed: the name touches no Tour or map, and the config-version UPDATE alone settles two renames at once.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var robot = await LoadAsync(robotId, actorUserId, requestId, cancellationToken);
        var prior = await PriorOperationAsync(actorUserId, requestId, cancellationToken);
        if (prior is not null)
        {
            if (prior.RobotId != robot.Id || prior.Action != Renamed) throw Replayed();
            return new(robot.Id, robot.RobotCode, robot.DisplayName ?? string.Empty, robot.ConfigVersion);
        }
        if (robot.ConfigVersion != expectedConfigVersion) throw Stale();
        if (string.Equals(robot.DisplayName?.Trim(), displayName, StringComparison.Ordinal))
            return new(robot.Id, robot.RobotCode, displayName, robot.ConfigVersion);

        var now = clock.GetUtcNow();
        var changed = await db.Robots.Where(r => r.Id == robot.Id && r.ConfigVersion == expectedConfigVersion)
            // The runtime role may update DisplayName only (ADR-0085); RobotCode stays as registered.
            .ExecuteUpdateAsync(update => update
                .SetProperty(r => r.ConfigVersion, r => r.ConfigVersion + 1)
                .SetProperty(r => r.DisplayName, displayName), cancellationToken);
        if (changed != 1) throw Stale();
        db.AuditLogs.Add(Audit(Renamed, robot, actorUserId, requestId, now,
            new { robotCode = robot.RobotCode, oldDisplayName = robot.DisplayName, newDisplayName = displayName }));
        await db.SaveChangesAsync(cancellationToken);
        var configVersion = await CurrentConfigVersionAsync(robot.Id, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new(robot.Id, robot.RobotCode, displayName, configVersion);
    }

    public Task<IReadOnlyList<RobotAffectedTour>> ListAffectedToursAsync(Guid robotId, Guid? mapVersionId, CancellationToken cancellationToken) =>
        RobotTourImpact.ListAsync(db, robotId, mapVersionId, cancellationToken);

    private async Task<Robot> LoadAsync(Guid robotId, Guid actorUserId, Guid requestId, CancellationToken cancellationToken,
        bool lockRobot = false)
    {
        await LockAsync($"robot-lifecycle:{actorUserId:D}:{requestId:D}", cancellationToken);
        if (lockRobot)
        {
            // Same order as Tour create and Start, and before any Robots read (round 6): a Tour either sees this or is
            // listed by it, and a Start claiming the robot never waits on this transaction's read of the row.
            await LockAsync($"map-poi:robot-deployment:{robotId:D}", cancellationToken);
            await LockAsync($"tour-robot-reservation:{robotId:D}", cancellationToken);
        }
        return await db.Robots.AsNoTracking().Include(r => r.AssignedMapVersion)
            .SingleOrDefaultAsync(r => r.Id == robotId && r.SourceType == "PHYSICAL", cancellationToken)
            ?? throw new NotFoundException("Physical robot", robotId);
    }

    private async Task<RobotLifecycleResult?> ReplayAsync(Robot robot, Guid actorUserId, Guid requestId, string action, CancellationToken cancellationToken)
    {
        var prior = await PriorOperationAsync(actorUserId, requestId, cancellationToken);
        if (prior is null) return null;
        if (prior.RobotId != robot.Id || prior.Action != action) throw Replayed();
        return new(robot.Id, robot.RobotCode, robot.DeactivatedAt, robot.DeactivationReason, robot.ConfigVersion,
            action == Deactivated ? await RobotTourImpact.ListAsync(db, robot.Id, null, cancellationToken) : []);
    }

    private Task<AuditLog?> PriorOperationAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        db.AuditLogs.AsNoTracking()
            .Where(audit => audit.ActorUserId == actorUserId && audit.CorrelationId == requestId &&
                (audit.Action == Deactivated || audit.Action == Activated || audit.Action == Renamed))
            .SingleOrDefaultAsync(cancellationToken);

    private static ConflictException Replayed() =>
        new("RequestId was already used for a different robot operation.", "ROBOT_LIFECYCLE_REPLAYED");

    private Task LockAsync(string resource, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(db, resource, 51082, "Could not acquire robot lifecycle lock.", cancellationToken);

    private Task<int> CurrentConfigVersionAsync(Guid robotId, CancellationToken cancellationToken) =>
        db.Robots.AsNoTracking().Where(r => r.Id == robotId).Select(r => r.ConfigVersion).SingleAsync(cancellationToken);

    private static AuditLog Audit<T>(string action, Robot robot, Guid actorUserId, Guid requestId, DateTimeOffset now, T data) => new()
    {
        ActorUserId = actorUserId, RobotId = robot.Id, CorrelationId = requestId,
        Action = action, EntityType = "Robot", EntityId = robot.Id.ToString("D"), ResultCode = "SUCCESS",
        DataJson = JsonSerializer.Serialize(data), OccurredAt = now
    };

    private static ConflictException Stale() => new("Robot đã thay đổi. Tải lại rồi thử lại.", "ROBOT_CONCURRENCY_CONFLICT");
}
