using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.TourEngagement;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>
/// ADR-0071: appends one STUDENT_QUESTION_ASKED Tour event. The Q&amp;A request is read-only and has no UnitOfWork, so this
/// writer saves its single insert itself; the context has no other pending change on that path. The visit is the one the
/// robot is at, read from the Tour's progress columns, or none while it is not observing a POI.
/// </summary>
public sealed class EfStudentQuestionEventRecorder(ApplicationDbContext db, TimeProvider clock) : IStudentQuestionEventRecorder
{
    public async Task RecordAsync(Guid tourId, string phase, string rowType, bool outOfScope, CancellationToken ct)
    {
        var tour = await db.Tours.AsNoTracking().Where(t => t.Id == tourId)
            .Select(t => new { t.State, t.CurrentStep, t.CurrentStopVisitId, t.StopVisitClosedAt, t.ActiveRouteId })
            .SingleOrDefaultAsync(ct);
        if (tour is null) return;
        var atPoi = tour.State == TourRuntime.Running && tour.CurrentStep == TourRuntime.Observing && tour.StopVisitClosedAt is null;
        db.TourEvents.Add(new TourEvent
        {
            TourId = tourId, EventType = TourEngagementEvents.QuestionAsked, OccurredAt = clock.GetUtcNow(),
            StopVisitId = atPoi ? tour.CurrentStopVisitId : null,
            DataJson = JsonSerializer.Serialize(new { phase, rowType, outOfScope })
        });
        await db.SaveChangesAsync(ct);
    }
}
