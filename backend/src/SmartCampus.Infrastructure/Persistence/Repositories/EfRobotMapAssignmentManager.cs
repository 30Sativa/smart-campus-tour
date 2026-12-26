using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfRobotMapAssignmentManager(ApplicationDbContext db, TimeProvider clock) : IRobotMapAssignmentManager
{
    private const string Assigned = "ROBOT_MAP_ASSIGNED";
    private const string Cleared = "ROBOT_MAP_CLEARED";
    public const string AutoDisableReason = "Tự tắt vì đổi bản đồ";

    public async Task<RobotMapAssignmentView> ChangeAsync(Guid robotId, Guid actorUserId, Guid requestId,
        int expectedConfigVersion, Guid? mapVersionId, CancellationToken cancellationToken)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        await SqlAppLock.AcquireAsync(
            db,
            $"robot-map-assignment:{actorUserId:D}:{requestId:D}",
            51081,
            "Could not acquire robot map assignment idempotency lock.",
            cancellationToken);

        // Before any Robots read: two assigns holding serializable row locks would otherwise deadlock on the holder check.
        var targetArea = mapVersionId is null ? null : await db.MapVersions.AsNoTracking()
            .Where(m => m.Id == mapVersionId).Select(m => m.AreaKey).SingleOrDefaultAsync(cancellationToken);
        if (targetArea is not null) await LockAreaAsync(targetArea, cancellationToken);
        // The lock map retirement takes (ADR-0041): a version cannot be retired between this check and the assignment.
        if (targetArea is not null) await LockMapPreparationAsync(mapVersionId!.Value, cancellationToken);
        // ADR-0066: the lock deployment checks, POI verification and Tours take after the map lock, so an assignment change
        // and a deployment check on the old map cannot pass each other. Same order: area, map preparation, robot deployment.
        await LockRobotDeploymentAsync(robotId, cancellationToken);

        var robot = await db.Robots.Include(r => r.AssignedMapVersion).ThenInclude(m => m!.AreaKeyNavigation)
            .Include(r => r.MapAssignedByUser)
            .SingleOrDefaultAsync(r => r.Id == robotId && r.SourceType == "PHYSICAL", cancellationToken);
        if (robot is null) throw new NotFoundException("Physical robot", robotId);

        var prior = await db.AuditLogs.AsNoTracking().Include(a => a.ActorUser)
            .Where(a => a.ActorUserId == actorUserId && a.CorrelationId == requestId &&
                (a.Action == Assigned || a.Action == Cleared))
            .SingleOrDefaultAsync(cancellationToken);
        if (prior is not null)
        {
            using var json = JsonDocument.Parse(prior.DataJson ?? "{}");
            var root = json.RootElement;
            if (prior.RobotId != robotId || !root.TryGetProperty("requestedMapVersionId", out var requestedValue) ||
                (requestedValue.ValueKind == JsonValueKind.Null ? (Guid?)null : requestedValue.GetGuid()) != mapVersionId)
                throw new ConflictException("RequestId was already used for a different robot map assignment.", "ROBOT_MAP_ASSIGNMENT_REPLAYED");
            Guid? priorVersionId = root.TryGetProperty("newMapVersionId", out var idValue) && idValue.ValueKind == JsonValueKind.String
                ? idValue.GetGuid() : null;
            var priorMap = priorVersionId is null ? null : await db.MapVersions.AsNoTracking()
                .Include(m => m.AreaKeyNavigation).SingleAsync(m => m.Id == priorVersionId, cancellationToken);
            return new(robot.Id, robot.RobotCode, priorMap?.Id, priorMap?.AreaKeyNavigation.DisplayName,
                priorMap?.VersionNumber, priorMap?.MapKey, priorMap?.FrameId,
                priorMap is null ? null : prior.OccurredAt, priorMap is null ? null : prior.ActorUser?.FullName,
                robot.ConfigVersion,
                await RobotTourImpact.ListAsync(db, robot.Id, priorMap?.Id, cancellationToken));
        }

        // ADR-0104: the configuration version, not the row version: telemetry rewrites the row every few seconds. Behind
        // the robot deployment lock above, so two changes from the same version reach this check one after the other.
        if (robot.ConfigVersion != expectedConfigVersion) throw ConcurrencyConflict();
        RobotLifecycleRules.EnsureActive(robot);
        // ADR-0092 decision 2: a scanning robot takes no map until its session ends (behind the same deployment lock the
        // session start takes, so neither passes the other).
        if (mapVersionId is not null && await db.MappingSessions.AsNoTracking()
                .AnyAsync(m => m.RobotId == robot.Id && (m.State == "RUNNING" || m.State == "SAVING"), cancellationToken))
            throw new ConflictException($"Robot {robot.RobotCode} đang quét bản đồ. Lưu hoặc hủy phiên quét trước khi gán bản đồ.", "ROBOT_MAPPING");

        MapVersion? target = null;
        if (mapVersionId is not null)
        {
            target = await db.MapVersions.Include(m => m.AreaKeyNavigation)
                .SingleOrDefaultAsync(m => m.Id == mapVersionId && m.ValidationStatus == "VALID", cancellationToken);
            if (target is null) throw new NotFoundException("Valid map version", mapVersionId);
            if (target.RetiredAt is not null) throw new ConflictException(MapRetirement.RetiredMessage, MapRetirement.RetiredCode);
            if (await AreaHolderAsync(target.AreaKey, robot.Id, cancellationToken) is { } holder)
                throw AreaTaken(target, holder);
        }

        var old = robot.AssignedMapVersion;
        var now = clock.GetUtcNow();
        // Assigning the version already held changes nothing: the assignment time, and so the live-data proof, stays.
        var changed = robot.AssignedMapVersionId != target?.Id;
        // Read behind the robot deployment lock taken above, which Start also takes before it claims the robot.
        if (changed) await RobotRunningTour.EnsureNoneAsync(db, robot.Id, robot.RobotCode, RobotRunningTour.ChangeMap, cancellationToken);
        if (changed)
        {
            robot.AssignedMapVersionId = target?.Id;
            robot.AssignedMapVersion = target;
            robot.AssignedAreaKey = target?.AreaKey;
            robot.MapAssignedAt = target is null ? null : now;
            robot.MapAssignedByUserId = target is null ? null : actorUserId;
            // ADR-0100 update: the pose the robot saved belongs to the old map.
            robot.LastSavedPoseJson = null;
            robot.LastSavedPoseAt = null;
            robot.ConfigVersion = expectedConfigVersion + 1;

            await EnqueueLoadMapAsync(robot.Id, target, now, actorUserId, cancellationToken);
        }
        // ADR-0066: the robot is no longer ready on its new map, so dispatch stops in the same transaction, audited as a
        // manual stop is (ADR-0049). It is not a dispatch request, so it carries no request id to replay.
        if (changed && robot.IsDispatchEnabled)
        {
            robot.IsDispatchEnabled = false;
            db.AuditLogs.Add(new AuditLog
            {
                ActorUserId = actorUserId, RobotId = robot.Id, EntityType = "Robot", EntityId = robot.Id.ToString("D"),
                Action = TourLifecycleEvents.DispatchChanged, ResultCode = "SUCCESS", OccurredAt = now,
                DataJson = JsonSerializer.Serialize(new
                {
                    enabled = false, reason = AutoDisableReason, automatic = true, mapAssignmentRequestId = requestId,
                    oldMapVersionId = old?.Id, newMapVersionId = target?.Id
                })
            });
        }
        var action = target is null ? Cleared : Assigned;
        db.AuditLogs.Add(new AuditLog
        {
            ActorUserId = actorUserId, RobotId = robot.Id, CorrelationId = requestId,
            Action = action, EntityType = "Robot", EntityId = robot.Id.ToString("D"), ResultCode = "SUCCESS",
            DataJson = JsonSerializer.Serialize(new
            {
                robotCode = robot.RobotCode,
                oldMapVersionId = old?.Id,
                oldMapKey = old?.MapKey,
                oldFrameId = old?.FrameId,
                requestedMapVersionId = target?.Id,
                newMapVersionId = target?.Id,
                mapKey = target?.MapKey,
                frameId = target?.FrameId
            }),
            OccurredAt = now
        });

        try
        {
            await db.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException exception)
            when (target is not null && EfSqlExceptionTranslator.IsUniqueIndexViolation(exception, "UX_Robots_AssignedArea"))
        {
            await tx.RollbackAsync(cancellationToken);
            throw AreaTaken(target, await AreaHolderAsync(target.AreaKey, robot.Id, cancellationToken) ?? "robot khác");
        }

        return new(robot.Id, robot.RobotCode, target?.Id, target?.AreaKeyNavigation.DisplayName,
            target?.VersionNumber, target?.MapKey, target?.FrameId,
            target is null ? null : now, target is null ? null : (await db.Users.AsNoTracking()
                .Where(u => u.Id == actorUserId).Select(u => u.FullName).SingleAsync(cancellationToken)),
            robot.ConfigVersion,
            await RobotTourImpact.ListAsync(db, robot.Id, target?.Id, cancellationToken));
    }

    public async Task<Guid> ReloadAssignedMapAsync(Guid robotId, Guid actorUserId, CancellationToken cancellationToken)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        await LockRobotDeploymentAsync(robotId, cancellationToken);

        var robot = await db.Robots.AsNoTracking()
            .Include(r => r.AssignedMapVersion)
            .SingleOrDefaultAsync(r => r.Id == robotId && r.SourceType == "PHYSICAL", cancellationToken)
            ?? throw new NotFoundException("Physical robot", robotId);
        RobotLifecycleRules.EnsureActive(robot);
        if (robot.AssignedMapVersion is not { } assigned)
            throw new ConflictException(RobotMapReadiness.NotAssignedMessage(robot), RobotMapReadiness.MapNotAssignedCode);
        await RobotRunningTour.EnsureNoneAsync(db, robot.Id, robot.RobotCode, RobotRunningTour.ChangeMap, cancellationToken);

        var now = clock.GetUtcNow();
        var command = await EnqueueLoadMapAsync(robot.Id, assigned, now, actorUserId, cancellationToken);
        db.AuditLogs.Add(new AuditLog
        {
            ActorUserId = actorUserId, RobotId = robot.Id, Action = "ROBOT_MAP_RELOAD_REQUESTED",
            EntityType = "Robot", EntityId = robot.Id.ToString("D"), ResultCode = "SUCCESS",
            DataJson = JsonSerializer.Serialize(new { robot.RobotCode, mapVersionId = assigned.Id, assigned.MapKey, assigned.FrameId, commandId = command.Id }),
            OccurredAt = now
        });
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return command.Id;
    }

    private async Task<RobotCommand> EnqueueLoadMapAsync(Guid robotId, MapVersion? target, DateTimeOffset now, Guid actorUserId, CancellationToken cancellationToken)
    {
        var openLoadMaps = await db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Kind = {RobotCommandKinds.LoadMap} AND IsOpen = 1")
            .ToArrayAsync(cancellationToken);
        if (openLoadMaps.Length > 0)
        {
            foreach (var open in openLoadMaps) open.CancelSuperseded(now);
            // Persist closure before inserting the replacement so UX_RobotCommands_OneOpenPrimary never collides.
            await db.SaveChangesAsync(cancellationToken);
        }
        var hasOpenGoTo = await db.RobotCommands.AsNoTracking()
            .AnyAsync(c => c.RobotId == robotId && c.Kind != RobotCommandKinds.Cancel && c.IsOpen, cancellationToken);
        if (hasOpenGoTo)
            throw new ConflictException("Robot đang có lệnh di chuyển chưa đóng; đối soát lệnh trước khi nạp bản đồ.", "ROBOT_HAS_OPEN_COMMAND");

        var command = RobotCommand.LoadMap(robotId, target?.Id, target?.MapKey, target?.FrameId, target?.PackageSha256, now, actorUserId);
        db.RobotCommands.Add(command);
        return command;
    }

    private Task LockRobotDeploymentAsync(Guid robotId, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            db,
            $"map-poi:robot-deployment:{robotId:D}",
            51022,
            "Could not acquire robot deployment state lock.",
            cancellationToken);

    private Task LockMapPreparationAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            db,
            $"map-poi:map-preparation:{mapVersionId:D}",
            51023,
            "Could not acquire map preparation state lock.",
            cancellationToken);

    // The unique index is the final guard; this lock makes the usual loser read the holder's name.
    private Task LockAreaAsync(string areaKey, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            db,
            $"robot-map-area:{areaKey}",
            51083,
            "Could not acquire robot map area lock.",
            cancellationToken);

    private Task<string?> AreaHolderAsync(string areaKey, Guid robotId, CancellationToken cancellationToken) =>
        db.Robots.AsNoTracking().Where(r => r.AssignedAreaKey == areaKey && r.Id != robotId)
            .Select(r => r.RobotCode).FirstOrDefaultAsync(cancellationToken);

    private static ConflictException AreaTaken(MapVersion map, string holder) =>
        new($"Khu vực {map.AreaKeyNavigation.DisplayName} đang được gán cho {holder}. Bỏ gán robot đó trước.", "MAP_AREA_ALREADY_ASSIGNED");

    private static ConflictException ConcurrencyConflict() =>
        new("Robot or assignment changed since it was loaded. Refresh and try again.", "ROBOT_MAP_ASSIGNMENT_STALE");
}
