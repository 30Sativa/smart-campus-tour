using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>ADR-0091: unlocked read of the running Tour's assigned robot, polled every 1–2 s per Viewer page.</summary>
public sealed class EfStudentRobotPositionReader(ApplicationDbContext db) : IStudentRobotPositionReader
{
    public Task<string?> FindRunningTourRobotCodeAsync(Guid tourId, CancellationToken ct) =>
        db.Tours.AsNoTracking()
            .Where(tour => tour.Id == tourId && tour.State == TourRuntime.Running && tour.AssignedRobot != null)
            .Select(tour => tour.AssignedRobot!.RobotCode)
            .FirstOrDefaultAsync(ct);
}
