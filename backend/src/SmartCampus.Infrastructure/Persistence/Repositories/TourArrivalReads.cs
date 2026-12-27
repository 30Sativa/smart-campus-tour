using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>ADR-0071: when the robot reached the stop of one visit, from that visit's STOP_ARRIVED event.</summary>
internal static class TourArrivalReads
{
    public static async Task<DateTimeOffset?> ArrivedAtAsync(ApplicationDbContext db, Guid tourId, Guid? visitId,
        CancellationToken ct) =>
        visitId is { } visit
            ? await db.TourEvents.AsNoTracking()
                .Where(e => e.TourId == tourId && e.StopVisitId == visit && e.EventType == TourLifecycleEvents.StopArrived)
                .OrderByDescending(e => e.Id)
                .Select(e => (DateTimeOffset?)e.OccurredAt)
                .FirstOrDefaultAsync(ct)
            : null;
}
