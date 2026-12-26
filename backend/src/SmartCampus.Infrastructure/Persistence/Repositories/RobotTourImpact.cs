using System.Data;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>SCHEDULED/READY Tours holding this robot whose route needs another map, or all of them with no map.</summary>
internal static class RobotTourImpact
{
    public static async Task<IReadOnlyList<RobotAffectedTour>> ListAsync(ApplicationDbContext db, Guid robotId, Guid? mapVersionId, CancellationToken cancellationToken) =>
        await db.TourRobotReservations.AsNoTracking()
            .Where(hold => hold.RobotId == robotId && hold.ReleasedAt == null &&
                (hold.Tour.State == "SCHEDULED" || hold.Tour.State == "READY") &&
                (mapVersionId == null || hold.Tour.RouteRevision == null || hold.Tour.RouteRevision.MapVersionId != mapVersionId))
            .OrderBy(hold => hold.Tour.ScheduledStartAt)
            .Select(hold => new RobotAffectedTour(hold.TourId, hold.Tour.Name, hold.Tour.ScheduledStartAt, hold.Tour.State))
            .ToArrayAsync(cancellationToken);
}
