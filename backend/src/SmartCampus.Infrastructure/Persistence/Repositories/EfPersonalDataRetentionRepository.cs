using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.PersonalDataRetention;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfPersonalDataRetentionRepository(ApplicationDbContext db) : IPersonalDataRetentionRepository
{
    public async Task<IReadOnlyList<Guid>> ListToursDueAsync(DateTimeOffset endedAtOrBefore, int limit, CancellationToken ct) =>
        await db.Tours.AsNoTracking()
            .Where(t => (t.State == "COMPLETED" || t.State == "CANCELLED") && (t.EndedAt ?? t.ScheduledStartAt) <= endedAtOrBefore
                && t.GroupRegistrations.Any()
                && !db.AuditLogs.Any(a => a.TourId == t.Id && a.Action == PersonalDataErasure.AuditAction))
            .OrderBy(t => t.EndedAt ?? t.ScheduledStartAt).ThenBy(t => t.Id).Select(t => t.Id).Take(limit).ToArrayAsync(ct);

    public Task<bool> HasErasureAsync(Guid tourId, CancellationToken ct) =>
        db.AuditLogs.AnyAsync(a => a.TourId == tourId && a.Action == PersonalDataErasure.AuditAction, ct);

    public async Task<IReadOnlyList<GroupRegistration>> LoadForErasureAsync(Guid tourId, CancellationToken ct) =>
        await db.GroupRegistrations.Where(r => r.TourId == tourId)
            .Include(r => r.RosterRows).ThenInclude(row => row.EmailChangeRequests)
            .Include(r => r.RosterRows).ThenInclude(row => row.Invitation).ThenInclude(invitation => invitation!.BrowserSessions)
            .AsSplitQuery().ToArrayAsync(ct);

    public void AddAudit(AuditLog audit) => db.AuditLogs.Add(audit);
}
