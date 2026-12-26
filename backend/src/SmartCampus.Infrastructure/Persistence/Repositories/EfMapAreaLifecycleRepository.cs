using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfMapAreaLifecycleRepository(ApplicationDbContext dbContext) : IMapAreaLifecycleRepository
{
    public async Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken)
    {
        // The same resource name EfMapVersionRepository.LockAreaAsync takes, so uploads, scans and POI writers queue behind it.
        await SqlAppLock.AcquireAsync(
            dbContext,
            $"map-poi:area:{areaKey}",
            51021,
            "Could not acquire map area version lock.",
            cancellationToken);

        return await dbContext.MapAreas
            .FromSqlInterpolated($"SELECT * FROM dbo.MapAreas WITH (UPDLOCK, HOLDLOCK, ROWLOCK) WHERE AreaKey = {areaKey}")
            .AsNoTracking()
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MapAreaVersionState>> ListAreaVersionsAsync(string areaKey, CancellationToken cancellationToken) =>
        await dbContext.MapVersions.AsNoTracking()
            .Where(version => version.AreaKey == areaKey)
            .Select(version => new MapAreaVersionState(version.Id, version.VersionNumber, version.RetiredAt))
            .ToArrayAsync(cancellationToken);

    public async Task<MapAreaRetireBlockers> GetRetireBlockersAsync(string areaKey, CancellationToken cancellationToken)
    {
        var areaVersions = dbContext.MapVersions.AsNoTracking().Where(version => version.AreaKey == areaKey);
        // The rule the single-version retire uses for robots: an active robot holding one of the versions.
        var robots = await dbContext.Robots.AsNoTracking()
            .Where(robot => robot.DeactivatedAt == null)
            .Join(areaVersions, robot => robot.AssignedMapVersionId, version => (Guid?)version.Id, (robot, version) => robot.RobotCode)
            .Distinct()
            .OrderBy(code => code)
            .ToArrayAsync(cancellationToken);
        var tours = await dbContext.Tours.AsNoTracking()
            .Where(tour => tour.State == "SCHEDULED" || tour.State == "READY" || tour.State == "RUNNING")
            .Join(dbContext.RouteRevisions.AsNoTracking(), tour => tour.RouteRevisionId, revision => (Guid?)revision.Id,
                (tour, revision) => new { tour.Id, tour.Name, tour.ScheduledStartAt, revision.MapVersionId })
            .Join(areaVersions, tour => tour.MapVersionId, version => version.Id, (tour, version) => tour)
            .OrderBy(tour => tour.ScheduledStartAt).ThenBy(tour => tour.Id)
            .Select(tour => tour.Name)
            .ToArrayAsync(cancellationToken);
        // A scan still RUNNING or SAVING would add a version to the area after the retire; the area lock held by the
        // caller is the one scan start and package upload take, so no new session can appear before the retire commits.
        var scanning = await dbContext.MappingSessions.AsNoTracking()
            .Where(session => session.AreaKey == areaKey &&
                (session.State == MappingSessionStates.Running || session.State == MappingSessionStates.Saving))
            .Select(session => session.Robot.RobotCode)
            .Distinct()
            .OrderBy(code => code)
            .ToArrayAsync(cancellationToken);
        return new(robots, tours, scanning);
    }

    public Task<IReadOnlyDictionary<string, MapAreaReferenceCounts>> CountReferencesAsync(
        IReadOnlyCollection<string> areaKeys, CancellationToken cancellationToken) =>
        MapAreaReferenceQueries.CountAsync(dbContext, areaKeys, cancellationToken);

    public async Task<MapAreaDeletion> DeleteAreaAsync(string areaKey, CancellationToken cancellationToken)
    {
        var sessionIds = await dbContext.MappingSessions.AsNoTracking()
            .Where(session => session.AreaKey == areaKey &&
                (session.State == "COMPLETED" || session.State == "CANCELLED" || session.State == "FAILED"))
            .Select(session => session.Id)
            .ToArrayAsync(cancellationToken);

        var deletedCommands = 0;
        var deletedSessions = 0;
        if (sessionIds.Length > 0)
        {
            // A session and its StartMapping/StopMapping commands point at each other, and CK_MappingSessions_End keeps the
            // StopMapping link and the result map of a COMPLETED session. So the finished sessions are first closed as
            // CANCELLED/AREA_DELETED with no links and no result; the rows are deleted below in this same transaction.
            await dbContext.MappingSessions
                .Where(session => sessionIds.Contains(session.Id))
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(session => session.State, "CANCELLED")
                    .SetProperty(session => session.EndReason, "AREA_DELETED")
                    .SetProperty(session => session.ResultMapVersionId, (Guid?)null)
                    .SetProperty(session => session.StartCommandId, (Guid?)null)
                    .SetProperty(session => session.StopCommandId, (Guid?)null), cancellationToken);
            deletedCommands = await dbContext.RobotCommands
                .Where(command => command.Purpose == "MAPPING" && command.MappingSessionId.HasValue &&
                    sessionIds.Contains(command.MappingSessionId.Value))
                .ExecuteDeleteAsync(cancellationToken);
            deletedSessions = await dbContext.MappingSessions
                .Where(session => sessionIds.Contains(session.Id))
                .ExecuteDeleteAsync(cancellationToken);
        }

        // Clear the area's remembered restore pointer before deleting its versions so FK_MapAreas_ActiveVersionIdAtRetire
        // never blocks deleting an empty area that was previously retired.
        await dbContext.MapAreas.Where(area => area.AreaKey == areaKey)
            .ExecuteUpdateAsync(setters => setters.SetProperty(area => area.ActiveVersionIdAtRetire, (Guid?)null), cancellationToken);

        // ADR-0100: the 3D model records of these versions (active or removed) go with them; the files stay on Cloudinary.
        await dbContext.MapVersionModels.Where(model => model.MapVersion.AreaKey == areaKey).ExecuteDeleteAsync(cancellationToken);

        // One statement, so an edited copy and its source version of the same area go together; the package bytes are
        // columns of these rows.
        var deletedVersions = await dbContext.MapVersions.Where(version => version.AreaKey == areaKey).ExecuteDeleteAsync(cancellationToken);
        await dbContext.MapAreas.Where(area => area.AreaKey == areaKey).ExecuteDeleteAsync(cancellationToken);
        return new(deletedVersions, deletedSessions, deletedCommands);
    }

    public Task SetActiveVersionIdAtRetireAsync(string areaKey, Guid? activeVersionId, CancellationToken cancellationToken) =>
        dbContext.MapAreas.Where(area => area.AreaKey == areaKey)
            .ExecuteUpdateAsync(setters => setters.SetProperty(area => area.ActiveVersionIdAtRetire, activeVersionId), cancellationToken);

    public void AddAuditLog(AuditLog auditLog) => dbContext.AuditLogs.Add(auditLog);
}
