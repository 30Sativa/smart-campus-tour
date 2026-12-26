using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>ADR-0098. Runs inside the caller's transaction; never saves on its own except <see cref="FlushAsync"/>.</summary>
public sealed class EfRouteRobotTestRepository(ApplicationDbContext db) : IRouteRobotTestRepository
{
    public Task<bool> HasOpenRunForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.RouteRobotTestRuns.AsNoTracking().AnyAsync(run => run.RobotId == robotId &&
            (run.Status == RouteRobotTestRunStatuses.Queued || run.Status == RouteRobotTestRunStatuses.Running), ct);

    public Task<RouteRobotTestRun?> FindRunAsync(Guid runId, CancellationToken ct) =>
        db.RouteRobotTestRuns.AsNoTracking()
            .Include(run => run.RouteRobotTestLegs)
            .Include(run => run.Robot)
            .Include(run => run.StartedByUser)
            .AsSplitQuery()
            .SingleOrDefaultAsync(run => run.Id == runId, ct);

    public Task<RouteRobotTestRun?> LockRunAsync(Guid runId, CancellationToken ct) =>
        db.RouteRobotTestRuns
            .FromSqlInterpolated($"SELECT * FROM dbo.RouteRobotTestRuns WITH (UPDLOCK, ROWLOCK) WHERE Id = {runId}")
            .Include(run => run.RouteRobotTestLegs)
            .SingleOrDefaultAsync(ct);

    public Task<RouteRobotTestRun?> LockRunByCommandIdAsync(Guid commandId, CancellationToken ct) =>
        db.RouteRobotTestRuns
            .FromSqlInterpolated($"""
                SELECT r.* FROM dbo.RouteRobotTestRuns r WITH (UPDLOCK, ROWLOCK)
                WHERE r.Id IN (SELECT l.RunId FROM dbo.RouteRobotTestLegs l WHERE l.RobotCommandId = {commandId})
                """)
            .Include(run => run.RouteRobotTestLegs)
            .SingleOrDefaultAsync(ct);

    public async Task<IReadOnlyList<RouteRobotTestRun>> ListRunsForRevisionAsync(Guid routeRevisionId, CancellationToken ct) =>
        await db.RouteRobotTestRuns.AsNoTracking()
            .Where(run => run.RouteRevisionId == routeRevisionId)
            .Include(run => run.RouteRobotTestLegs)
            .Include(run => run.Robot)
            .Include(run => run.StartedByUser)
            .AsSplitQuery()
            .OrderByDescending(run => run.StartedAt).ThenByDescending(run => run.Id)
            .ToArrayAsync(ct);

    public Task<RobotCommand?> FindOpenGoToAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.RobotId == robotId &&
            c.Purpose == RobotCommandPurposes.RouteTest && c.Kind == RobotCommandKinds.GoTo && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenGoToAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = 'ROUTE_TEST' AND Kind = 'GoTo' AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> FindOpenCancelForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().OrderBy(c => c.IssuedAt).FirstOrDefaultAsync(c => c.RobotId == robotId &&
            c.Purpose == RobotCommandPurposes.RouteTest && c.Kind == RobotCommandKinds.Cancel && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenCancelForRobotAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = 'ROUTE_TEST' AND Kind = 'Cancel' AND IsOpen = 1")
            .OrderBy(c => c.IssuedAt)
            .FirstOrDefaultAsync(ct);

    public Task<RobotCommand?> LockOpenCancelAsync(Guid goToCommandId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE TargetCommandId = {goToCommandId} AND Kind = 'Cancel' AND Purpose = 'ROUTE_TEST' AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<Guid?> FindLastArrivedTourStopAsync(Guid tourId, Guid exceptCommandId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking()
            .Where(c => c.TourId == tourId && c.Id != exceptCommandId && c.Purpose == RobotCommandPurposes.Tour &&
                c.Kind == RobotCommandKinds.GoTo && c.State == RobotCommandStates.Arrived && c.RouteRevisionStopId != null)
            .OrderByDescending(c => c.CompletedAt).ThenByDescending(c => c.IssuedAt)
            .Select(c => c.RouteRevisionStopId)
            .FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<RobotLegEvidenceCount>> CountLegEvidenceAsync(Guid mapVersionId, IReadOnlyCollection<string> nodes,
        CancellationToken ct)
    {
        if (nodes.Count == 0) return [];
        var rows = await db.RobotLegEvidences.AsNoTracking()
            .Where(evidence => evidence.MapVersionId == mapVersionId && nodes.Contains(evidence.FromNode) && nodes.Contains(evidence.ToNode))
            .GroupBy(evidence => new { evidence.FromNode, evidence.ToNode })
            .Select(group => new { group.Key.FromNode, group.Key.ToNode, TimesRun = group.Count(), TimesWithin = group.Count(evidence => evidence.Within) })
            .ToArrayAsync(ct);
        return rows.Select(row => new RobotLegEvidenceCount(row.FromNode, row.ToNode, row.TimesRun, row.TimesWithin)).ToArray();
    }

    public void Add(RobotCommand command) => db.RobotCommands.Add(command);

    public void Add(RouteRobotTestRun run) => db.RouteRobotTestRuns.Add(run);

    public void Add(RobotLegEvidence evidence) => db.RobotLegEvidences.Add(evidence);

    public void AddAuditLog(AuditLog auditLog) => db.AuditLogs.Add(auditLog);

    public Task FlushAsync(CancellationToken ct) => db.SaveChangesAsync(ct);
}
