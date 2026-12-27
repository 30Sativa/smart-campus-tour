using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfRobotCommandRepository(ApplicationDbContext db) : IRobotCommandRepository
{
    public Task<RobotCommand?> FindAsync(Guid id, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, ct);

    public Task<RobotCommand?> LockAsync(Guid id, CancellationToken ct) =>
        db.RobotCommands.FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE Id = {id}").SingleOrDefaultAsync(ct);

    public void Add(RobotCommand command) => db.RobotCommands.Add(command);

    public async Task<IReadOnlyList<RobotCommand>> ListOpenAsync(CancellationToken ct) =>
        await db.RobotCommands.AsNoTracking().Where(c => c.IsOpen).ToArrayAsync(ct);

    public async Task<IReadOnlyList<RobotCommand>> ListOpenPrimaryAsync(CancellationToken ct) =>
        await db.RobotCommands.AsNoTracking().Where(c => c.IsOpen && c.Kind != RobotCommandKinds.Cancel).ToArrayAsync(ct);

    public Task<bool> HasOpenAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.RobotId == robotId && c.IsOpen, ct);

    public Task<bool> HasOpenPrimaryAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.RobotId == robotId && c.Kind != RobotCommandKinds.Cancel && c.IsOpen, ct);

    public async Task<IReadOnlyList<RobotCommand>> LockOpenPrimaryAsync(Guid robotId, CancellationToken ct) =>
        await db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Kind <> {RobotCommandKinds.Cancel} AND IsOpen = 1")
            .ToArrayAsync(ct);

    public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.RobotId == robotId && c.Kind == RobotCommandKinds.LoadMap && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenLoadMapAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Kind = {RobotCommandKinds.LoadMap} AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public async Task RecordMapLoadSuccessAsync(Guid robotId, Guid? mapVersionId, byte[]? packageSha256, DateTimeOffset now, CancellationToken ct)
    {
        var row = await MapLoadAsync(robotId, ct);
        row.LoadedMapVersionId = mapVersionId;
        row.LoadedPackageSha256 = mapVersionId is null ? null : packageSha256;
        row.MapLoadedAt = mapVersionId is null ? null : now;
        row.LastMapLoadErrorCode = null;
        row.LastMapLoadErrorAt = null;
        row.UpdatedAt = now;
    }

    public async Task RecordMapLoadFailureAsync(Guid robotId, string reasonCode, DateTimeOffset now, CancellationToken ct)
    {
        // Keep LoadedMapVersionId/LoadedPackageSha256/MapLoadedAt intact: robot keeps its previous map on failure.
        var row = await MapLoadAsync(robotId, ct);
        row.LastMapLoadErrorCode = reasonCode;
        row.LastMapLoadErrorAt = now;
        row.UpdatedAt = now;
    }

    private async Task<RobotMapLoad> MapLoadAsync(Guid robotId, CancellationToken ct)
    {
        if (await db.RobotMapLoads.SingleOrDefaultAsync(x => x.RobotId == robotId, ct) is { } row) return row;
        row = new RobotMapLoad { RobotId = robotId };
        db.RobotMapLoads.Add(row);
        return row;
    }

    public Task<RobotCommand?> FindOpenNavAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.Nav && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenNavAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = {RobotCommandPurposes.Nav} AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<bool> HasOpenMappingAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.RobotId == robotId && c.IsOpen &&
            (c.Kind == RobotCommandKinds.StartMapping || c.Kind == RobotCommandKinds.StopMapping), ct);

    public async Task<IReadOnlyList<RobotCommand>> ListForMappingSessionAsync(Guid sessionId, CancellationToken ct)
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

    public Task<RobotCommand?> FindOpenGoToAsync(Guid robotId, string purpose, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.RobotId == robotId && c.Purpose == purpose &&
            c.Kind == RobotCommandKinds.GoTo && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenGoToAsync(Guid robotId, string purpose, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = {purpose} AND Kind = {RobotCommandKinds.GoTo} AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> FindOpenCancelAsync(Guid robotId, string purpose, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().OrderBy(c => c.IssuedAt).FirstOrDefaultAsync(c => c.RobotId == robotId && c.Purpose == purpose &&
            c.Kind == RobotCommandKinds.Cancel && c.IsOpen, ct);

    public Task<RobotCommand?> LockOpenCancelAsync(Guid robotId, string purpose, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Purpose = {purpose} AND Kind = {RobotCommandKinds.Cancel} AND IsOpen = 1")
            .OrderBy(c => c.IssuedAt)
            .FirstOrDefaultAsync(ct);

    /// <summary>
    /// 'Cancel' is a literal: only then can SQL Server seek <c>UX_RobotCommands_OneOpenCancelPerTarget</c>. Otherwise it may
    /// scan, and lock, the open commands of every robot.
    /// </summary>
    public Task<RobotCommand?> LockOpenCancelOfAsync(Guid goToId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE TargetCommandId = {goToId} AND Kind = 'Cancel' AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<bool> HasOpenCancelOfAsync(Guid goToId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.TargetCommandId == goToId && c.IsOpen, ct);

    public Task<Guid?> FindOpenTourIdAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().Where(c => c.RobotId == robotId && c.IsOpen && c.TourId != null).Select(c => c.TourId).FirstOrDefaultAsync(ct);

    public Task<RobotCommand?> LockOpenTourGoToAsync(Guid tourId, CancellationToken ct) =>
        db.RobotCommands
            .FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE TourId = {tourId} AND Kind = {RobotCommandKinds.GoTo} AND IsOpen = 1")
            .SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> FindLegGoToAsync(Guid legId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.LegId == legId && c.Kind == RobotCommandKinds.GoTo, ct);
}
