using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfMapVersionRepository(ApplicationDbContext dbContext) : IMapVersionRepository
{
    public async Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken cancellationToken) =>
        await dbContext.MapAreas.AsNoTracking()
            .Where(area => !area.MapVersions.Any() || area.MapVersions.Any(version => version.RetiredAt == null))
            .OrderBy(area => area.DisplayName).ThenBy(area => area.AreaKey)
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken cancellationToken)
    {
        var areas = await dbContext.MapAreas.AsNoTracking()
            .OrderBy(area => area.DisplayName).ThenBy(area => area.AreaKey)
            .Select(area => new MapAreaOption(
                area.AreaKey,
                area.DisplayName,
                area.MapVersions.Count(version => version.RetiredAt == null),
                false,
                area.MapVersions.Count(),
                null))
            .ToArrayAsync(cancellationToken);
        // The same counts "Xóa khu vực" runs again under its locks; here they only decide whether the button shows.
        var references = await MapAreaReferenceQueries.CountAsync(dbContext, areas.Select(area => area.AreaKey).ToArray(), cancellationToken);
        return areas.Select(area =>
        {
            var counts = references.GetValueOrDefault(area.AreaKey, MapAreaReferenceCounts.None);
            return area with { CanDelete = counts.IsEmpty, DeleteBlockedBy = MapAreaLifecycleCodes.DeleteBlockedBy(counts) };
        }).ToArray();
    }

    public Task LockNewAreaNamesAsync(CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            dbContext,
            "map-poi:new-area-names",
            51021,
            "Could not acquire new map area name lock.",
            cancellationToken);

    public async Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken)
    {
        await SqlAppLock.AcquireAsync(
            dbContext,
            $"map-poi:area:{areaKey}",
            51021,
            "Could not acquire map area version lock.",
            cancellationToken);

        return await dbContext.MapAreas
            .FromSqlInterpolated($"SELECT * FROM dbo.MapAreas WITH (UPDLOCK, HOLDLOCK, ROWLOCK) WHERE AreaKey = {areaKey}")
            .SingleOrDefaultAsync(cancellationToken);
    }

    public Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken cancellationToken) =>
        dbContext.MapAreas.AsNoTracking().SingleOrDefaultAsync(area => area.AreaKey == areaKey, cancellationToken);

    public Task<MapVersion?> FindMapUploadRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.MapVersions.Include(map => map.AreaKeyNavigation)
            .SingleOrDefaultAsync(map => map.UploadedByUserId == actorUserId && map.UploadRequestId == requestId, cancellationToken);

    public async Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] packageSha256, CancellationToken cancellationToken) =>
        await dbContext.MapVersions.AsNoTracking()
            .Where(map => map.AreaKey == areaKey && map.PackageSha256 == packageSha256)
            .Select(map => (int?)map.VersionNumber)
            .SingleOrDefaultAsync(cancellationToken);

    public async Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(
        byte[] packageSha256, Guid? excludeMapVersionId, CancellationToken cancellationToken)
    {
        var query = dbContext.MapVersions.AsNoTracking()
            .Where(map => map.RetiredAt == null && map.PackageSha256 == packageSha256);
        if (excludeMapVersionId is { } excludedId)
            query = query.Where(map => map.Id != excludedId);
        return await query
            .OrderBy(map => map.UploadedAt).ThenBy(map => map.Id)
            .Select(map => new ActiveMapPackageMatch(
                map.Id,
                map.AreaKey,
                map.AreaKeyNavigation.DisplayName,
                map.VersionNumber))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken cancellationToken) =>
        dbContext.MapVersions.AsNoTracking().Where(map => map.AreaKey == areaKey)
            .OrderByDescending(map => map.VersionNumber).FirstOrDefaultAsync(cancellationToken);

    public Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int versionNumber, CancellationToken cancellationToken) =>
        dbContext.MapVersions.AsNoTracking()
            .SingleOrDefaultAsync(map => map.AreaKey == areaKey && map.VersionNumber == versionNumber, cancellationToken);

    public async Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken cancellationToken)
    {
        var current = await dbContext.MapVersions.Where(map => map.AreaKey == areaKey)
            .Select(map => (int?)map.VersionNumber).MaxAsync(cancellationToken);
        return (current ?? 0) + 1;
    }

    public Task<MapVersion?> FindMapVersionAsync(Guid id, bool includePackage, CancellationToken cancellationToken)
    {
        IQueryable<MapVersion> query = dbContext.MapVersions.Include(map => map.AreaKeyNavigation).Include(map => map.RetiredByUser)
            .Include(map => map.ScannedByRobot).Include(map => map.SourceMapVersion);
        if (!includePackage) query = query.AsNoTracking();
        return query.SingleOrDefaultAsync(map => map.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? areaKey, int take, bool includeRetired, CancellationToken cancellationToken)
    {
        var query = dbContext.MapVersions.AsNoTracking().Include(map => map.AreaKeyNavigation).Include(map => map.RetiredByUser)
            .Include(map => map.ScannedByRobot).Include(map => map.SourceMapVersion).AsQueryable();
        // Pickers never offer a retired version (ADR-0041); Map Management asks for them explicitly.
        if (!includeRetired) query = query.Where(map => map.RetiredAt == null);
        if (areaKey is not null) query = query.Where(map => map.AreaKey == areaKey);
        return await query.OrderByDescending(map => map.UploadedAt).ThenBy(map => map.Id).Take(take).ToArrayAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken cancellationToken) =>
        await LatestPhysicalRobotDeploymentChecks.Query(dbContext).ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken cancellationToken) =>
        await MapVersionLabels.WithAssignedMapsAsync(dbContext, await dbContext.Robots.AsNoTracking()
            .Where(robot => robot.SourceType == "PHYSICAL" && robot.DeactivatedAt == null && robot.AssignedMapVersionId != null)
            .ToArrayAsync(cancellationToken), cancellationToken);

    public async Task<Robot?> ReadRobotForReadinessAsync(Guid robotId, CancellationToken cancellationToken) =>
        await MapVersionLabels.WithAssignedMapAsync(dbContext, await dbContext.Robots.AsNoTracking()
            .SingleOrDefaultAsync(robot => robot.Id == robotId && robot.SourceType == "PHYSICAL", cancellationToken), cancellationToken);

    public Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid robotId, CancellationToken cancellationToken) =>
        dbContext.RobotMapLoads.AsNoTracking().SingleOrDefaultAsync(load => load.RobotId == robotId, cancellationToken);

    public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken cancellationToken) =>
        dbContext.RobotCommands.AsNoTracking()
            .SingleOrDefaultAsync(command => command.RobotId == robotId && command.Kind == RobotCommandKinds.LoadMap && command.IsOpen, cancellationToken);

    public Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.MapDeploymentChecks.Include(check => check.Robot)
            .SingleOrDefaultAsync(check => check.CheckedByUserId == actorUserId && check.RequestId == requestId, cancellationToken);

    public Task<Robot?> FindPhysicalRobotAsync(string robotCode, CancellationToken cancellationToken) =>
        dbContext.Robots.SingleOrDefaultAsync(robot => robot.RobotCode == robotCode && robot.SourceType == "PHYSICAL", cancellationToken);

    public Task LockRobotDeploymentStateAsync(Guid robotId, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            dbContext,
            $"map-poi:robot-deployment:{robotId:D}",
            51022,
            "Could not acquire robot deployment state lock.",
            cancellationToken);

    public Task<bool> LockAndReadConnectionConfirmationAsync(Guid robotId, CancellationToken cancellationToken) =>
        dbContext.Robots
            .FromSqlInterpolated($"SELECT * FROM dbo.Robots WITH (UPDLOCK, HOLDLOCK) WHERE Id = {robotId}")
            .AsNoTracking()
            .Select(robot => robot.FirstAcceptedSyncAt != null)
            .SingleOrDefaultAsync(cancellationToken);

    public Task LockMapPreparationStateAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            dbContext,
            $"map-poi:map-preparation:{mapVersionId:D}",
            51023,
            "Could not acquire map preparation state lock.",
            cancellationToken);

    public async Task<bool> IsMapVersionRetiredAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        await dbContext.MapVersions.AsNoTracking().Where(map => map.Id == mapVersionId)
            .Select(map => map.RetiredAt != null).SingleOrDefaultAsync(cancellationToken);

    public async Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid mapVersionId, CancellationToken cancellationToken)
    {
        // Column-limited so the lock never reads the package bytes.
        var rows = await dbContext.Database.SqlQuery<MapRetirementRow>($"""
            SELECT Id, RetiredAt FROM dbo.MapVersions WITH (UPDLOCK, HOLDLOCK, ROWLOCK) WHERE Id = {mapVersionId}
            """).ToListAsync(cancellationToken);
        return rows.Count == 0 ? (false, null) : (true, rows[0].RetiredAt);
    }

    public Task SetMapVersionRetirementAsync(Guid mapVersionId, DateTimeOffset? retiredAt, Guid? retiredByUserId, string? reason,
        CancellationToken cancellationToken) =>
        // The runtime may update only these three columns of a stored map version.
        dbContext.MapVersions.Where(map => map.Id == mapVersionId).ExecuteUpdateAsync(setters => setters
            .SetProperty(map => map.RetiredAt, retiredAt)
            .SetProperty(map => map.RetiredByUserId, retiredByUserId)
            .SetProperty(map => map.RetirementReason, reason), cancellationToken);

    public async Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid mapVersionId, CancellationToken cancellationToken)
    {
        var routes = await dbContext.Routes.AsNoTracking()
            .Where(route => dbContext.RouteRevisions.Any(revision => revision.RouteId == route.Id && revision.MapVersionId == mapVersionId))
            .OrderBy(route => route.Name).ThenBy(route => route.Id)
            .ToArrayAsync(cancellationToken);
        var robots = await dbContext.Robots.AsNoTracking()
            .Where(robot => robot.AssignedMapVersionId == mapVersionId && robot.DeactivatedAt == null)
            .OrderBy(robot => robot.RobotCode)
            .Select(robot => new MapRetirementRobot(robot.Id, robot.RobotCode))
            .ToArrayAsync(cancellationToken);
        // The same rule as the Technical POI and route queues: submitted and still waiting for a result.
        var pendingPois = (await EfPoiVerificationRepository.BuildSubmittedVerificationQueueQuery(dbContext, mapVersionId)
                .ToArrayAsync(cancellationToken))
            .Select(revision => new MapRetirementPendingPoi(revision.ProposalId, revision.Name, revision.RevisionNumber))
            .ToArray();
        var pendingRoutes = await dbContext.RouteRevisions.AsNoTracking()
            .Where(revision => revision.MapVersionId == mapVersionId &&
                dbContext.RouteRevisionSubmissions.Any(submission => submission.RouteRevisionId == revision.Id) &&
                !dbContext.RouteTestRuns.Any(run => run.RouteRevisionId == revision.Id))
            .OrderBy(revision => revision.CreatedAt).ThenBy(revision => revision.Id)
            .Select(revision => new MapRetirementPendingRoute(revision.RouteId, revision.Id, revision.Name, revision.RevisionNumber))
            .ToArrayAsync(cancellationToken);
        var tours = await dbContext.Tours.AsNoTracking()
            .Where(tour => (tour.State == "SCHEDULED" || tour.State == "READY") &&
                tour.RouteRevision != null && tour.RouteRevision.MapVersionId == mapVersionId)
            .OrderBy(tour => tour.ScheduledStartAt).ThenBy(tour => tour.Id)
            .Select(tour => new MapRetirementTour(tour.Id, tour.Name, tour.ScheduledStartAt, tour.State))
            .ToArrayAsync(cancellationToken);
        return new(mapVersionId,
            routes.Select(route => new MapRetirementRoute(route.Id, route.Name, route.IsOpenForNewTours)).ToArray(),
            robots, pendingPois, pendingRoutes, tours);
    }

    public async Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid robotId, CancellationToken cancellationToken) =>
        await MapVersionLabels.WithMapAsync(dbContext, await dbContext.MapDeploymentChecks.AsNoTracking().Include(check => check.Robot)
            .Where(check => check.RobotId == robotId)
            .OrderByDescending(check => check.CheckedAt).ThenByDescending(check => check.Id)
            .FirstOrDefaultAsync(cancellationToken), cancellationToken);

    public Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid mapVersionId, Guid? robotId, CancellationToken cancellationToken)
    {
        var query = dbContext.MapDeploymentChecks.AsNoTracking().Include(check => check.Robot)
            .Where(check => check.MapVersionId == mapVersionId);
        if (robotId.HasValue) query = query.Where(check => check.RobotId == robotId.Value);
        return query.OrderByDescending(check => check.CheckedAt).ThenByDescending(check => check.Id).FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        await dbContext.MapDeploymentChecks.AsNoTracking().Include(check => check.Robot)
            .Where(check => check.MapVersionId == mapVersionId)
            .OrderByDescending(check => check.CheckedAt).ThenByDescending(check => check.Id)
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        await dbContext.MapDeploymentChecks.AsNoTracking().Include(check => check.Robot)
            .Where(check => check.MapVersionId == mapVersionId)
            .OrderByDescending(check => check.CheckedAt).ThenBy(check => check.Id)
            .ToArrayAsync(cancellationToken);

    public void Add(MapArea area) => dbContext.MapAreas.Add(area);
    public void Add(MapVersion mapVersion) => dbContext.MapVersions.Add(mapVersion);
    public void Add(MapDeploymentCheck deploymentCheck) => dbContext.MapDeploymentChecks.Add(deploymentCheck);
    public void AddAuditLog(AuditLog auditLog) => dbContext.AuditLogs.Add(auditLog);

    public Task FlushAsync(CancellationToken cancellationToken) => dbContext.SaveChangesAsync(cancellationToken);

    public Task<bool> HasPassedDeploymentCheckAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        dbContext.MapDeploymentChecks.AsNoTracking()
            .AnyAsync(check => check.MapVersionId == mapVersionId && check.LocalizationPassed && check.DisplayPassed, cancellationToken);

    public async Task<MapVersionReplacementInfo?> TryReplaceUncheckedAssignedInAreaAsync(
        string areaKey, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var candidate = await (
            from robot in dbContext.Robots
            join oldMap in dbContext.MapVersions.AsNoTracking() on robot.AssignedMapVersionId equals oldMap.Id
            where robot.SourceType == "PHYSICAL"
                && robot.DeactivatedAt == null
                && robot.CurrentTourId == null
                && oldMap.AreaKey == areaKey
                && oldMap.Id != newVersion.Id
                && oldMap.RetiredAt == null
            select new { RobotId = robot.Id, OldVersionId = oldMap.Id, OldVersionNumber = oldMap.VersionNumber })
            .FirstOrDefaultAsync(cancellationToken);

        if (candidate is null)
            return null;

        return await ReplaceCoreAsync(candidate.RobotId, candidate.OldVersionId, candidate.OldVersionNumber,
            newVersion, actorUserId, now, cancellationToken);
    }

    public async Task<MapVersionReplacementInfo?> ReplaceUncheckedVersionForRobotAsync(
        Guid robotId, Guid oldMapVersionId, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var oldVersion = await dbContext.MapVersions.AsNoTracking()
            .Where(map => map.Id == oldMapVersionId && map.Id != newVersion.Id && map.AreaKey == newVersion.AreaKey && map.RetiredAt == null)
            .Select(map => new { map.Id, map.VersionNumber })
            .SingleOrDefaultAsync(cancellationToken);
        if (oldVersion is null)
            return null;

        return await ReplaceCoreAsync(robotId, oldVersion.Id, oldVersion.VersionNumber,
            newVersion, actorUserId, now, cancellationToken);
    }

    public async Task<string?> AssignScannedVersionToFreeRobotAsync(
        Guid robotId, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await LockRobotDeploymentStateAsync(robotId, cancellationToken);
        var robot = await dbContext.Robots
            .FromSqlInterpolated($"SELECT * FROM dbo.Robots WITH (UPDLOCK, HOLDLOCK) WHERE Id = {robotId}")
            .SingleOrDefaultAsync(cancellationToken);
        if (robot is null || robot.SourceType != "PHYSICAL" || robot.DeactivatedAt != null || robot.CurrentTourId != null
            || robot.AssignedMapVersionId != null)
            return null;
        // One robot per area (UX_Robots_AssignedArea): a robot already holding this area keeps it.
        if (await dbContext.Robots.AnyAsync(other => other.Id != robotId && other.AssignedAreaKey == newVersion.AreaKey, cancellationToken))
            return null;

        var loadCommand = await AssignAndQueueLoadMapAsync(robot, newVersion, actorUserId, now, cancellationToken);
        dbContext.AuditLogs.Add(new AuditLog
        {
            ActorUserId = actorUserId,
            RobotId = robot.Id,
            Action = UploadScannedMapPackageCommandHandler.AutoAssignAuditAction,
            EntityType = "Robot",
            EntityId = robot.Id.ToString("D"),
            ResultCode = "SUCCESS",
            OccurredAt = now,
            DataJson = System.Text.Json.JsonSerializer.Serialize(new
            {
                robotCode = robot.RobotCode,
                newMapVersionId = newVersion.Id,
                toVersion = newVersion.VersionNumber,
                areaKey = newVersion.AreaKey,
                loadCommandId = loadCommand?.Id
            })
        });
        return robot.RobotCode;
    }

    /// <summary>
    /// Switches the locked <paramref name="robot"/> to <paramref name="newVersion"/>: dispatch and Nav off, open LoadMaps
    /// superseded, and LoadMap(vN) queued unless another primary command is open (the mapping lifecycle queues it later).
    /// </summary>
    private async Task<RobotCommand?> AssignAndQueueLoadMapAsync(
        Robot robot, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        robot.AssignedMapVersionId = newVersion.Id;
        robot.AssignedAreaKey = newVersion.AreaKey;
        robot.MapAssignedAt = now;
        robot.MapAssignedByUserId = actorUserId;
        robot.IsDispatchEnabled = false;
        // ADR-0104: a configuration change, so an open dialog on the old assignment goes stale. The row is read under
        // UPDLOCK, HOLDLOCK, so no other configuration write can land between that read and this save.
        robot.ConfigVersion++;
        // ADR-0100 update: the pose the robot saved belongs to the old map.
        robot.LastSavedPoseJson = null;
        robot.LastSavedPoseAt = null;
        if (robot.NavActive)
        {
            robot.NavActive = false;
            robot.NavChangedAt = now;
        }

        var openLoadMaps = await dbContext.RobotCommands
            .Where(cmd => cmd.RobotId == robot.Id && cmd.Kind == RobotCommandKinds.LoadMap && cmd.IsOpen)
            .ToListAsync(cancellationToken);
        if (openLoadMaps.Count > 0)
        {
            foreach (var open in openLoadMaps)
                open.CancelSuperseded(now, UncheckedMapVersionReplacer.SupersededReason);
            // Persist closure before inserting the replacement so UX_RobotCommands_OneOpenPrimary never collides.
            await dbContext.SaveChangesAsync(cancellationToken);
        }

        var hasBlockingOpenPrimary = await dbContext.RobotCommands.AnyAsync(
            cmd => cmd.RobotId == robot.Id && cmd.Kind != RobotCommandKinds.Cancel && cmd.Kind != RobotCommandKinds.LoadMap && cmd.IsOpen,
            cancellationToken);
        RobotCommand? loadCommand = null;
        if (!hasBlockingOpenPrimary)
        {
            loadCommand = RobotCommand.LoadMap(
                robot.Id, newVersion.Id, newVersion.MapKey, newVersion.FrameId, newVersion.PackageSha256, now, actorUserId);
            dbContext.RobotCommands.Add(loadCommand);
        }
        return loadCommand;
    }

    private async Task<MapVersionReplacementInfo?> ReplaceCoreAsync(
        Guid robotId, Guid oldVersionId, int oldVersionNumber, MapVersion newVersion,
        Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var alreadyChecked = await HasPassedDeploymentCheckAsync(oldVersionId, cancellationToken);
        if (alreadyChecked)
            return null;

        await LockRobotDeploymentStateAsync(robotId, cancellationToken);
        var robot = await dbContext.Robots
            .FromSqlInterpolated($"SELECT * FROM dbo.Robots WITH (UPDLOCK, HOLDLOCK) WHERE Id = {robotId}")
            .SingleOrDefaultAsync(cancellationToken);
        if (robot is null || robot.DeactivatedAt != null || robot.CurrentTourId != null)
            return null;

        var loadCommand = await AssignAndQueueLoadMapAsync(robot, newVersion, actorUserId, now, cancellationToken);

        await SetMapVersionRetirementAsync(
            oldVersionId, now, actorUserId, UncheckedMapVersionReplacer.RetireReason(newVersion.VersionNumber), cancellationToken);

        dbContext.AuditLogs.Add(new AuditLog
        {
            ActorUserId = actorUserId,
            RobotId = robot.Id,
            Action = UncheckedMapVersionReplacer.AuditAction,
            EntityType = "MapVersion",
            EntityId = newVersion.Id.ToString("D"),
            ResultCode = "SUCCESS",
            OccurredAt = now,
            DataJson = System.Text.Json.JsonSerializer.Serialize(new
            {
                summary = UncheckedMapVersionReplacer.AuditSummary(robot.RobotCode, oldVersionNumber, newVersion.VersionNumber),
                robotCode = robot.RobotCode,
                fromVersion = oldVersionNumber,
                toVersion = newVersion.VersionNumber,
                oldMapVersionId = oldVersionId,
                newMapVersionId = newVersion.Id,
                loadCommandId = loadCommand?.Id
            })
        });

        return new MapVersionReplacementInfo(oldVersionNumber, robot.Id, robot.RobotCode);
    }

    private sealed class MapRetirementRow
    {
        public Guid Id { get; init; }
        public DateTimeOffset? RetiredAt { get; init; }
    }
}
