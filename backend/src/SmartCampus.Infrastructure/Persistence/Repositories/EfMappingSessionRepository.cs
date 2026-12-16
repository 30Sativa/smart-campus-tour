using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>ADR-0092. Runs inside the Tour command transaction; never saves on its own except <see cref="FlushAsync"/>.</summary>
public sealed class EfMappingSessionRepository(ApplicationDbContext db) : IMappingSessionRepository
{
    private static readonly string[] Active = [MappingSessionStates.Running, MappingSessionStates.Saving];

    public Task LockStartRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct) =>
        SqlAppLock.AcquireAsync(db, $"mapping-session:start:{actorUserId:D}:{requestId:D}", 51290,
            "Could not acquire mapping session request lock.", ct);

    // The same resource as EfRobotMapAssignmentManager, deployment checks and Tour Start (ADR-0066).
    public Task LockRobotAsync(Guid robotId, CancellationToken ct) =>
        SqlAppLock.AcquireAsync(db, $"map-poi:robot-deployment:{robotId:D}", 51022,
            "Could not acquire robot deployment state lock.", ct);

    public Task<MappingSession?> FindByRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct) =>
        db.MappingSessions.AsNoTracking()
            .SingleOrDefaultAsync(m => m.StartedByUserId == actorUserId && m.RequestId == requestId, ct);

    public Task<Robot?> ReadPhysicalRobotAsync(Guid robotId, CancellationToken ct) =>
        db.Robots.AsNoTracking().SingleOrDefaultAsync(r => r.Id == robotId && r.SourceType == "PHYSICAL", ct);

    public Task<Robot?> FindPhysicalRobotByCodeAsync(string robotCode, CancellationToken ct) =>
        db.Robots.AsNoTracking().SingleOrDefaultAsync(r => r.RobotCode == robotCode && r.SourceType == "PHYSICAL", ct);

    public Task<string?> FindEffectiveReservationTourNameAsync(Guid robotId, DateTimeOffset now, CancellationToken ct) =>
        db.TourRobotReservations.AsNoTracking()
            .Where(r => r.RobotId == robotId && r.ReleasedAt == null && r.EndsAt > now)
            .OrderBy(r => r.StartsAt).Select(r => r.Tour.Name).FirstOrDefaultAsync(ct);

    public Task<MappingSession?> LockAsync(Guid sessionId, CancellationToken ct) =>
        db.MappingSessions
            .FromSqlInterpolated($"SELECT * FROM dbo.MappingSessions WITH (UPDLOCK, ROWLOCK) WHERE Id = {sessionId}")
            .SingleOrDefaultAsync(ct);

    public Task<MappingSession?> LockActiveForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.MappingSessions
            .FromSqlInterpolated($"SELECT * FROM dbo.MappingSessions WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND State IN ('RUNNING', 'SAVING')")
            .SingleOrDefaultAsync(ct);

    public Task<MappingSession?> FindActiveForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.MappingSessions.AsNoTracking().SingleOrDefaultAsync(m => m.RobotId == robotId && Active.Contains(m.State), ct);

    public Task<MappingSession?> FindActiveForAreaAsync(string areaKey, CancellationToken ct) =>
        db.MappingSessions.AsNoTracking().SingleOrDefaultAsync(m => m.AreaKey == areaKey && Active.Contains(m.State), ct);

    public async Task<bool> IsAreaRetiredAsync(string areaKey, CancellationToken ct)
    {
        var versions = db.MapVersions.AsNoTracking().Where(version => version.AreaKey == areaKey);
        return await versions.AnyAsync(ct) && !await versions.AnyAsync(version => version.RetiredAt == null, ct);
    }

    public Task<MappingSession?> ReadAsync(Guid sessionId, CancellationToken ct) =>
        WithView(db.MappingSessions.AsNoTracking()).SingleOrDefaultAsync(m => m.Id == sessionId, ct);

    public async Task<IReadOnlyList<MappingSession>> ListAsync(bool activeOnly, int take, CancellationToken ct)
    {
        var query = WithView(db.MappingSessions.AsNoTracking());
        if (activeOnly) query = query.Where(m => Active.Contains(m.State));
        return await query.OrderByDescending(m => m.StartedAt).ThenBy(m => m.Id).Take(take).ToArrayAsync(ct);
    }

    public async Task<IReadOnlyList<RobotCommand>> LockOpenPrimaryCommandsAsync(Guid robotId, CancellationToken ct) =>
        await db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Kind <> {RobotCommandKinds.Cancel} AND IsOpen = 1")
            .ToArrayAsync(ct);

    public async Task<IReadOnlyList<RobotCommand>> ListOpenPrimaryCommandsAsync(CancellationToken ct) =>
        await db.RobotCommands.AsNoTracking().Where(c => c.IsOpen && c.Kind != RobotCommandKinds.Cancel).ToArrayAsync(ct);

    public async Task<IReadOnlyDictionary<Guid, string>> ListEffectiveReservationTourNamesAsync(DateTimeOffset now, CancellationToken ct) =>
        (await db.TourRobotReservations.AsNoTracking()
            .Where(r => r.ReleasedAt == null && r.EndsAt > now)
            .OrderBy(r => r.StartsAt).Select(r => new { r.RobotId, TourName = r.Tour.Name }).ToArrayAsync(ct))
        .GroupBy(r => r.RobotId).ToDictionary(g => g.Key, g => g.First().TourName);

    public Task<bool> HasOpenMappingCommandAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.RobotId == robotId && c.IsOpen &&
            (c.Kind == RobotCommandKinds.StartMapping || c.Kind == RobotCommandKinds.StopMapping), ct);

    public Task<RobotCommand?> FindCommandAsync(Guid commandId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.Id == commandId, ct);

    public async Task<IReadOnlyList<RobotCommand>> ListSessionCommandsAsync(Guid sessionId, CancellationToken ct)
    {
        // Tracked changes not yet flushed would be missed by an untracked read: prefer the tracked copy.
        var stored = await db.RobotCommands.AsNoTracking().Where(c => c.MappingSessionId == sessionId)
            .OrderBy(c => c.IssuedAt).ThenBy(c => c.Id).ToListAsync(ct);
        var tracked = db.ChangeTracker.Entries<RobotCommand>().Select(e => e.Entity)
            .Where(c => c.MappingSessionId == sessionId).ToDictionary(c => c.Id);
        var merged = stored.Select(c => tracked.Remove(c.Id, out var live) ? live : c).ToList();
        merged.AddRange(tracked.Values);
        return merged.OrderBy(c => c.IssuedAt).ThenBy(c => c.Id).ToArray();
    }

    public Task FlushAsync(CancellationToken ct) => db.SaveChangesAsync(ct);

    public Task TouchPreviewAsync(Guid sessionId, DateTimeOffset at, CancellationToken ct) =>
        db.MappingSessions.Where(m => m.Id == sessionId && Active.Contains(m.State))
            .ExecuteUpdateAsync(u => u
                // Only the first accepted frame (LastPreviewAt still NULL) stamps FirstPreviewAt; a session from before
                // v1.31 that already had previews keeps NULL rather than a late, misleading time.
                .SetProperty(m => m.FirstPreviewAt, m => m.LastPreviewAt == null ? at : m.FirstPreviewAt)
                .SetProperty(m => m.LastPreviewAt, at), ct);

    public void Add(MappingSession session) => db.MappingSessions.Add(session);

    public void Add(RobotCommand command) => db.RobotCommands.Add(command);

    public void AddAuditLog(AuditLog auditLog) => db.AuditLogs.Add(auditLog);

    private static IQueryable<MappingSession> WithView(IQueryable<MappingSession> query) => query
        .Include(m => m.Robot).Include(m => m.AreaKeyNavigation).Include(m => m.StartedByUser)
        .Include(m => m.ResultMapVersion).Include(m => m.ReplacedMapVersion);
}
