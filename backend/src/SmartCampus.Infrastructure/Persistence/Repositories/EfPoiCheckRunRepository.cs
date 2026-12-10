using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfPoiCheckRunRepository(ApplicationDbContext db) : IPoiCheckRunRepository
{
    public async Task<Robot?> LockPhysicalRobotAsync(Guid robotId, CancellationToken ct) =>
        await db.Robots
            .FromSqlInterpolated($"SELECT * FROM dbo.Robots WITH (UPDLOCK, ROWLOCK) WHERE Id = {robotId} AND SourceType = 'PHYSICAL'")
            .Include(r => r.RobotMapLoad)
            .Include(r => r.AssignedMapVersion)
            .SingleOrDefaultAsync(ct);

    public Task<bool> HasActiveMappingSessionAsync(Guid robotId, CancellationToken ct) =>
        db.MappingSessions.AsNoTracking()
            .AnyAsync(s => s.RobotId == robotId && (s.State == "RUNNING" || s.State == "SAVING"), ct);

    public Task<bool> HasOpenPrimaryCommandAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking()
            .AnyAsync(c => c.RobotId == robotId && c.Kind != RobotCommandKinds.Cancel && c.IsOpen, ct);

    public Task<bool> HasOpenPoiCheckRunAsync(Guid robotId, CancellationToken ct) =>
        db.PoiCheckRuns.AsNoTracking()
            .AnyAsync(r => r.PhysicalRobotId == robotId && (r.Status == PoiCheckRunStatuses.Queued || r.Status == PoiCheckRunStatuses.Running), ct);

    public Task<RobotCommand?> FindOpenNavCommandAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking()
            .SingleOrDefaultAsync(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.Nav && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenNavCommandAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = 'NAV' AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> FindOpenPoiCheckGoToAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking()
            .SingleOrDefaultAsync(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.PoiCheck && c.Kind == RobotCommandKinds.GoTo && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenPoiCheckGoToAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = 'POI_CHECK' AND Kind = 'GoTo' AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> FindOpenPoiCheckCancelForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking()
            .FirstOrDefaultAsync(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.PoiCheck && c.Kind == RobotCommandKinds.Cancel && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenPoiCheckCancelForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = 'POI_CHECK' AND Kind = 'Cancel' AND IsOpen = 1")
            .FirstOrDefaultAsync(ct);

    public Task<RobotCommand?> LockOpenPoiCheckCancelAsync(Guid goToCommandId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE TargetCommandId = {goToCommandId} AND Kind = 'Cancel' AND Purpose = 'POI_CHECK' AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<PoiCheckRun?> FindByIdAsync(Guid runId, CancellationToken ct) =>
        db.PoiCheckRuns.AsNoTracking()
            .Include(r => r.PhysicalRobot)
            .Include(r => r.StartedByUser)
            .SingleOrDefaultAsync(r => r.Id == runId, ct);

    public Task<PoiCheckRun?> LockByIdAsync(Guid runId, CancellationToken ct) =>
        db.PoiCheckRuns
            .FromSqlInterpolated($"SELECT * FROM dbo.PoiCheckRuns WITH (UPDLOCK, ROWLOCK) WHERE Id = {runId}")
            .Include(r => r.PhysicalRobot)
            .Include(r => r.StartedByUser)
            .SingleOrDefaultAsync(ct);

    public Task<PoiCheckRun?> LockByCommandIdAsync(Guid commandId, CancellationToken ct) =>
        db.PoiCheckRuns
            .FromSqlInterpolated($"SELECT * FROM dbo.PoiCheckRuns WITH (UPDLOCK, ROWLOCK) WHERE RobotCommandId = {commandId}")
            .Include(r => r.PhysicalRobot)
            .SingleOrDefaultAsync(ct);

    public async Task<IReadOnlyList<PoiCheckRun>> ListByPoiRevisionAsync(Guid poiRevisionId, CancellationToken ct) =>
        await db.PoiCheckRuns.AsNoTracking()
            .Where(r => r.PoiRevisionId == poiRevisionId)
            .Include(r => r.PhysicalRobot)
            .Include(r => r.StartedByUser)
            .OrderByDescending(r => r.StartedAt)
            .ToArrayAsync(ct);

    public async Task<IReadOnlySet<Guid>> ListOpenPoiCheckRunRobotIdsAsync(CancellationToken ct)
    {
        var ids = await db.PoiCheckRuns.AsNoTracking()
            .Where(r => r.Status == PoiCheckRunStatuses.Queued || r.Status == PoiCheckRunStatuses.Running)
            .Select(r => r.PhysicalRobotId)
            .ToArrayAsync(ct);
        return ids.ToHashSet();
    }

    public Task<PoiProposalRevision?> FindPoiRevisionWithDetailsAsync(Guid poiRevisionId, CancellationToken ct) =>
        db.PoiProposalRevisions.AsNoTracking()
            .Include(r => r.Proposal)
            .Include(r => r.MapVersion).ThenInclude(m => m.AreaKeyNavigation)
            .Include(r => r.PoiProposalSubmission)
            .Include(r => r.PoiVerificationRecord)
            .SingleOrDefaultAsync(r => r.Id == poiRevisionId, ct);

    public async Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken ct) =>
        await db.Robots.AsNoTracking()
            .Where(r => r.SourceType == "PHYSICAL")
            .Include(r => r.RobotMapLoad)
            .Include(r => r.AssignedMapVersion)
            .OrderBy(r => r.DisplayName).ThenBy(r => r.RobotCode)
            .ToArrayAsync(ct);

    public void Add(RobotCommand command) => db.RobotCommands.Add(command);

    public void Add(PoiCheckRun run) => db.PoiCheckRuns.Add(run);

    public void AddAuditLog(AuditLog auditLog) => db.AuditLogs.Add(auditLog);

    public Task FlushAsync(CancellationToken ct) => db.SaveChangesAsync(ct);
}
