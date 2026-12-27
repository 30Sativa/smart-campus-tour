using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfPhysicalRobotRepository(ApplicationDbContext dbContext) : IPhysicalRobotRepository
{
    private const string RobotCodeConflict = "ROBOT_CODE_CONFLICT";

    public async Task<Robot?> LockPhysicalRobotAsync(Guid robotId, CancellationToken cancellationToken) =>
        await dbContext.Robots
            .FromSqlInterpolated($"SELECT * FROM dbo.Robots WITH (UPDLOCK, ROWLOCK) WHERE Id = {robotId} AND SourceType = 'PHYSICAL'")
            .Include(robot => robot.RobotMapLoad)
            .Include(robot => robot.AssignedMapVersion)
            .SingleOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken cancellationToken) =>
        await dbContext.Robots.AsNoTracking()
            .Where(robot => robot.SourceType == "PHYSICAL")
            .Include(robot => robot.RobotMapLoad)
            .Include(robot => robot.AssignedMapVersion)
            .OrderBy(robot => robot.DisplayName).ThenBy(robot => robot.RobotCode)
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<Robot>> ListPhysicalRobotsAsync(CancellationToken cancellationToken) =>
        await dbContext.Robots.AsNoTracking()
            .Where(robot => robot.SourceType == "PHYSICAL")
            .Include(robot => robot.CredentialIssuedByUser)
            .Include(robot => robot.CredentialRevokedByUser)
            .Include(robot => robot.AssignedMapVersion).ThenInclude(map => map!.AreaKeyNavigation)
            .Include(robot => robot.MapAssignedByUser)
            .Include(robot => robot.CurrentTour)
            .Include(robot => robot.RobotMapLoad)
            .Include(robot => robot.HostMovedToRobot)
            .OrderBy(robot => robot.DisplayName).ThenBy(robot => robot.RobotCode)
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksAsync(CancellationToken cancellationToken) =>
        await LatestPhysicalRobotDeploymentChecks.Query(dbContext).ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<UpcomingTourTarget>> ListUpcomingTourTargetsAsync(DateTimeOffset from, DateTimeOffset to,
        CancellationToken cancellationToken)
    {
        var tours = await dbContext.Tours.AsNoTracking()
            .Where(tour => (tour.State == "SCHEDULED" || tour.State == "READY") && tour.OperationalStatus == null && tour.StartedAt == null &&
                tour.RouteRevisionId != null && tour.ScheduledStartAt >= from && tour.ScheduledStartAt < to)
            .Select(tour => new
            {
                tour.Id, tour.Name, tour.ScheduledStartAt,
                RobotId = tour.TourRobotReservations.Where(reservation => reservation.ReleasedAt == null)
                    .Select(reservation => (Guid?)reservation.RobotId).FirstOrDefault(),
                Revision = new RouteRevision
                {
                    Id = tour.RouteRevision!.Id, RouteId = tour.RouteRevision.RouteId,
                    MapVersionId = tour.RouteRevision.MapVersionId, MapPackageSha256 = tour.RouteRevision.MapPackageSha256
                }
            })
            .ToArrayAsync(cancellationToken);
        var mapIds = tours.Select(tour => tour.Revision.MapVersionId).Distinct().ToArray();
        // The package bytes are not needed for the rule, only its checksum.
        var maps = await dbContext.MapVersions.AsNoTracking().Where(map => mapIds.Contains(map.Id))
            .Select(map => new MapVersion
            {
                Id = map.Id, AreaKey = map.AreaKey, VersionNumber = map.VersionNumber, MapKey = map.MapKey, FrameId = map.FrameId,
                PackageSha256 = map.PackageSha256,
                AreaKeyNavigation = new MapArea { AreaKey = map.AreaKeyNavigation.AreaKey, DisplayName = map.AreaKeyNavigation.DisplayName }
            })
            .ToDictionaryAsync(map => map.Id, cancellationToken);
        return tours.Where(tour => tour.RobotId is not null && maps.ContainsKey(tour.Revision.MapVersionId))
            .OrderBy(tour => tour.ScheduledStartAt).ThenBy(tour => tour.Id)
            .Select(tour => new UpcomingTourTarget(tour.Id, tour.Name, tour.ScheduledStartAt, tour.RobotId!.Value, tour.Revision,
                maps[tour.Revision.MapVersionId]))
            .ToArray();
    }

    // The table holds tens of rows; reading every code keeps the match independent of the column collation.
    public async Task<IReadOnlyList<string>> ListRobotCodesAsync(CancellationToken cancellationToken) =>
        await dbContext.Robots.AsNoTracking().Select(robot => robot.RobotCode).ToArrayAsync(cancellationToken);

    public async Task<bool> TryInsertRegisteredRobotAsync(Robot robot, AuditLog auditLog, CancellationToken cancellationToken)
    {
        var robotEntry = dbContext.Robots.Add(robot);
        var auditEntry = dbContext.AuditLogs.Add(auditLog);
        try
        {
            // One SaveChanges is one SQL transaction: the robot and its audit commit or fail together.
            await dbContext.SaveChangesAsync(cancellationToken);
            return true;
        }
        // ApplicationDbContext.SaveChangesAsync turns the UQ_Robots_RobotCode violation into this conflict.
        catch (ConflictException exception) when (exception.Code == RobotCodeConflict)
        {
            // Nothing was written; stop tracking both so the pipeline's final save does not retry them.
            auditEntry.State = EntityState.Detached;
            robotEntry.State = EntityState.Detached;
            return false;
        }
    }
}
