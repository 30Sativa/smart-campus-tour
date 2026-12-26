using System.Linq.Expressions;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.TourEngagement.Models;
using SmartCampus.Application.Features.Tours.Cancellation;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Application.Features.Tours.VideoMode;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Extensions;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfTourManagementRepository(ApplicationDbContext db) : ITourManagementRepository
{
    public async Task<IReadOnlyList<TourLifecycleStamp>> ListLifecycleStampsAsync(Guid tourId, CancellationToken ct) =>
        (await db.TourEvents.AsNoTracking()
            .Where(e => e.TourId == tourId && e.ActorUserId != null &&
                        (e.EventType == TourLifecycleEvents.Ready || e.EventType == TourLifecycleEvents.Reopened))
            .Join(db.Users.AsNoTracking(), e => e.ActorUserId, u => (Guid?)u.Id, (e, u) => new { e.Id, e.EventType, e.OccurredAt, UserId = u.Id, u.FullName })
            .OrderBy(e => e.OccurredAt).ThenBy(e => e.Id).ToArrayAsync(ct))
        .Select(e => new TourLifecycleStamp(e.EventType, new ActorStamp(e.UserId, e.FullName, e.OccurredAt))).ToArray();

    public async Task<IAsyncDisposable> BeginReadAsync(Guid id, CancellationToken ct) =>
        await RegistrationReadSnapshot.ForTourAsync(db, id, ct);

    private static readonly Expression<Func<Tour, TourSummary>> Summary = t => new(
        t.Id, t.Name, t.Description, t.RouteId, t.Route.Name, t.ActiveRouteId, t.ScheduledStartAt,
        t.State, t.CreatedByUserId, t.CreatedAt, t.UpdatedAt, Convert.ToBase64String(t.RowVersion),
        t.GroupRegistrations.Count, t.GroupRegistrations.SelectMany(r => r.RosterRows).Count(row => row.IsActive && row.Invitation != null),
        t.RouteRevisionId, t.TourRobotReservations.Where(r => r.ReleasedAt == null)
            .Select(r => new TourReservationView(r.Robot.RobotCode, r.StartsAt, r.EndsAt, r.MeasuredDurationSeconds, r.ReleasedAt,
                r.ExpectedDurationSeconds ?? r.MeasuredDurationSeconds)).FirstOrDefault(),
        // The leg command FindLegCommandAsync reads, as subqueries of this one statement.
        new TourExecutionSummary(t.OperationalStatus, t.AssistanceReason, t.CurrentStep,
            t.RobotCommands.Where(c => c.LegId == t.CurrentLegId && c.Kind == RobotCommandKinds.GoTo).Select(c => c.State).FirstOrDefault(),
            t.RobotCommands.Any(c => c.Kind == RobotCommandKinds.GoTo && c.State == RobotCommandStates.Unknown)),
        // The assigned Operator (ADR-0034); a legacy Tour has none. CreatedByUserId is attribution, never this.
        t.OperatorUser == null ? null : new RouteTestParticipantView(t.OperatorUser.Id, t.OperatorUser.FullName, t.OperatorUser.Username),
        null, t.Capacity,
        t.GroupRegistrations.SelectMany(r => r.RosterRows).Count(row => row.IsActive && (row.ParticipationState == RosterParticipationStates.Pending || row.ParticipationState == RosterParticipationStates.Accepted)),
        t.IsShortNotice ? t.ScheduledStartAt : t.ScheduledStartAt.AddHours(-TourSchedule.RegistrationCloseHours), t.IsShortNotice,
        null, null, t.StartedAt, t.EndedAt, t.EndReason);

    public Task LockRequestAsync(Guid actor, Guid requestId, CancellationToken ct) =>
        SqlAppLock.AcquireAsync(db, $"tour-management:{actor:D}:{requestId:D}", 51021, "Tour request lock unavailable.", ct);

    public Task<AuditLog?> FindRequestAsync(Guid actor, Guid requestId, CancellationToken ct) =>
        db.AuditLogs.AsNoTracking().SingleOrDefaultAsync(a => a.ActorUserId == actor && a.CorrelationId == requestId &&
            a.EntityType == "Tour" && (a.Action == "TOUR_CREATED" || a.Action == "TOUR_UPDATED" || a.Action == "TOUR_CANCELLED" ||
            a.Action == TourLifecycleEvents.Ready || a.Action == TourLifecycleEvents.Reopened ||
            a.Action == TourLifecycleEvents.Started || a.Action == TourLifecycleEvents.Next ||
            a.Action == TourLifecycleEvents.EndedEarly || a.Action == TourLifecycleEvents.LegRetried ||
            a.Action == TourLifecycleEvents.CommandReconciled ||
            a.Action == TourLifecycleEvents.CapacityChanged || a.Action == TourLifecycleEvents.OperatorChanged ||
            a.Action == TourLifecycleEvents.NarrationRefreshed), ct);

    public async Task<PagedResult<TourSummary>> ListAsync(TourListRequest request, CancellationToken ct)
    {
        var query = db.Tours.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            var search = request.Search.Trim();
            query = query.Where(t => t.Name.Contains(search) || (t.Description != null && t.Description.Contains(search))
                || t.Route.Name.Contains(search) || (t.RouteRevision != null && t.RouteRevision.Name.Contains(search)));
        }
        if (request.State is not null) query = query.Where(t => t.State == request.State);
        query = request.Phase switch
        {
            TourPhases.Upcoming => query.Where(t => (t.State == "SCHEDULED" || t.State == "READY") && t.ScheduledStartAt > request.Now),
            TourPhases.Running => query.Where(t => t.State == "RUNNING"),
            TourPhases.Finished => query.Where(t => t.State == "COMPLETED" || t.State == "ENDED" || t.State == "CANCELLED"),
            _ => query
        };
        if (request.OperatorUserId is { } operatorUserId) query = query.Where(t => t.OperatorUserId == operatorUserId);
        if (request.NeedsReconcile)
            query = query.Where(t => t.RobotCommands.Any(c => c.Kind == RobotCommandKinds.GoTo && c.State == RobotCommandStates.Unknown));
        if (request.From.HasValue) query = query.Where(t => t.ScheduledStartAt >= request.From.Value);
        if (request.To.HasValue) query = query.Where(t => t.ScheduledStartAt <= request.To.Value);
        var ordered = request.Sort switch
        {
            "name" => query.OrderBy(t => t.Name),
            "-name" => query.OrderByDescending(t => t.Name),
            "-scheduledStartAt" => query.OrderByDescending(t => t.ScheduledStartAt),
            "createdAt" => query.OrderBy(t => t.CreatedAt),
            "-createdAt" => query.OrderByDescending(t => t.CreatedAt),
            _ => query.OrderBy(t => t.ScheduledStartAt)
        };
        return await ordered.ThenBy(t => t.Id).Select(Summary).ToPagedResultAsync(request.Page, request.Size, ct);
    }

    public async Task RecordOperatorContactAsync(Guid tourId, Guid actor, DateTimeOffset now, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var tour = await db.Tours.FromSqlInterpolated($"SELECT * FROM dbo.Tours WITH (UPDLOCK, ROWLOCK) WHERE Id = {tourId}")
            .AsNoTracking().SingleOrDefaultAsync(ct);
        if (tour is { State: TourRuntime.Running } && tour.OperatorUserId == actor)
        {
            var lastSeen = await GetOperatorLastSeenAsync(tourId, ct);
            if (lastSeen is null || now - lastSeen.Value >= TimeSpan.FromSeconds(10))
                await SetOperatorLastSeenAsync(tourId, now, ct);
        }
        await transaction.CommitAsync(ct);
    }

    public Task SetOperatorLastSeenAsync(Guid tourId, DateTimeOffset now, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE dbo.TourOperatorPresence SET LastSeenAt = {now} WHERE TourId = {tourId};
            IF @@ROWCOUNT = 0 INSERT INTO dbo.TourOperatorPresence (TourId, LastSeenAt) VALUES ({tourId}, {now});
            """, ct);

    public Task<DateTimeOffset?> GetOperatorLastSeenAsync(Guid tourId, CancellationToken ct) =>
        db.Database.SqlQuery<DateTimeOffset?>($"SELECT LastSeenAt AS Value FROM dbo.TourOperatorPresence WHERE TourId = {tourId}")
            .SingleOrDefaultAsync(ct);

    public async Task<IReadOnlyList<Guid>> GetEndedEarlyNoticeRegistrationIdsAsync(Guid tourId, CancellationToken ct) =>
        await db.GroupRegistrations.AsNoTracking().Where(r => r.TourId == tourId && r.RosterRows.Any(row =>
            row.IsActive && row.ParticipationState == RosterParticipationStates.Accepted))
            .OrderBy(r => r.Id).Select(r => r.Id).ToArrayAsync(ct);

    public async Task<TourEndedEarlyView?> GetEndedEarlyAsync(Guid tourId, CancellationToken ct)
    {
        var ended = await db.TourEvents.AsNoTracking().Where(e => e.TourId == tourId && e.EventType == TourLifecycleEvents.EndedEarly)
            .Select(e => new { e.ActorUserId, ActorName = e.ActorUser == null ? null : e.ActorUser.FullName, e.DataJson })
            .SingleOrDefaultAsync(ct);
        if (ended?.DataJson is null) return null;
        using var data = JsonDocument.Parse(ended.DataJson);
        if (!data.RootElement.TryGetProperty("byBackupStaff", out var backup) || !backup.GetBoolean()) return null;
        var tour = await db.Tours.AsNoTracking().Where(t => t.Id == tourId)
            .Select(t => new { t.OperatorUserId, OperatorName = t.OperatorUser == null ? null : t.OperatorUser.FullName }).SingleAsync(ct);
        var lastSeen = data.RootElement.GetProperty("operatorLastSeenAt");
        return new(ended.ActorUserId!.Value, ended.ActorName!, tour.OperatorUserId, tour.OperatorName,
            lastSeen.ValueKind == JsonValueKind.Null ? null : lastSeen.GetDateTimeOffset());
    }

    public async Task<TourVideoModeView> GetVideoModeAsync(Guid tourId, CancellationToken ct)
    {
        var last = await TourVideoModeReads.Switches(db, tourId).OrderByDescending(e => e.Id)
            .Select(e => new { e.EventType, e.OccurredAt, ActorName = e.ActorUser == null ? null : e.ActorUser.FullName, e.ReasonNote })
            .FirstOrDefaultAsync(ct);
        var hasVideo = await db.Tours.AsNoTracking().AnyAsync(t => t.Id == tourId && t.FallbackVideoUrl != null, ct);
        var mode = TourVideoModes.Of(last?.EventType);
        // ADR-0075 stage 2: the POI chosen since the newest switch; a switch starts the recording over.
        var selection = mode != TourVideoModes.Fallback ? null : await TourVideoModeReads.SwitchesAndSelections(db, tourId)
            .OrderByDescending(e => e.Id).Select(e => new { e.EventType, e.DataJson }).FirstOrDefaultAsync(ct);
        var chosen = selection?.EventType == TourLifecycleEvents.FallbackVideoPoiSelected
            ? TourFallbackVideoPoi.Parse(selection.DataJson)?.RevisionStopId : null;
        return new(mode, last?.OccurredAt, last?.ActorName, last?.ReasonNote, hasVideo, chosen);
    }

    public async Task<FallbackVideoMarksData?> GetFallbackVideoMarksAsync(Guid tourId, CancellationToken ct) =>
        TourFallbackVideoMarks.Parse(await db.TourEvents.AsNoTracking()
            .Where(e => e.TourId == tourId && e.EventType == TourLifecycleEvents.FallbackVideoMarksSet)
            .OrderByDescending(e => e.Id).Select(e => e.DataJson).FirstOrDefaultAsync(ct));

    public Task<Tour?> FindAsync(Guid id, CancellationToken ct) => db.Tours.AsNoTracking().SingleOrDefaultAsync(t => t.Id == id, ct);
    public Task<TourSummary?> GetSummaryAsync(Guid id, CancellationToken ct) =>
        db.Tours.AsNoTracking().Where(t => t.Id == id).Select(Summary).SingleOrDefaultAsync(ct);

    public async Task<TourUsage> GetUsageAsync(Guid id, CancellationToken ct) => new(
        await db.GroupRegistrations.AnyAsync(r => r.TourId == id, ct),
        await db.TourAllowedBranches.AnyAsync(b => b.TourId == id, ct),
        // Short-notice creation, READY and Reopen are Staff decisions before Start; they must not lock the Tour as if it had run.
        await db.TourEvents.AnyAsync(e => e.TourId == id && e.EventType != "TOUR_ROUTE_CHANGED" && e.EventType != TourLifecycleEvents.CreatedShortNotice &&
            e.EventType != TourLifecycleEvents.Ready && e.EventType != TourLifecycleEvents.Reopened &&
            // ADR-0071: a question counted in the waiting room is not operational use of the Tour.
            e.EventType != TourEngagementEvents.QuestionAsked &&
            // ADR-0075 stage 2: setting the fallback video marks is preparation, not use; it must not lock the Tour.
            e.EventType != TourLifecycleEvents.FallbackVideoMarksSet, ct) ||
            await db.BranchRequests.AnyAsync(b => b.TourId == id, ct),
        await db.Robots.AnyAsync(r => r.CurrentTourId == id, ct));

    public async Task<IReadOnlyList<GroupRegistration>> LoadCancellationRegistrationsAsync(Guid id, CancellationToken ct) =>
        await db.GroupRegistrations.Where(r => r.TourId == id).OrderBy(r => r.Id).ToArrayAsync(ct);

    public Task LockRobotReservationsAsync(Guid robotId, CancellationToken ct) =>
        SqlAppLock.AcquireAsync(db, $"tour-robot-reservation:{robotId:D}", 51103, "Robot reservation lock unavailable.", ct);

    public async Task<IReadOnlyList<TourReservationHold>> GetActiveReservationsAsync(Guid robotId, DateTimeOffset startsAt, DateTimeOffset endsAt, CancellationToken ct) =>
        await db.TourRobotReservations.AsNoTracking().Where(r => r.RobotId == robotId && r.ReleasedAt == null &&
            r.StartsAt < endsAt && r.EndsAt > startsAt).OrderBy(r => r.StartsAt)
            .Select(r => new TourReservationHold(r.Tour.Name, r.StartsAt, r.EndsAt)).ToArrayAsync(ct);

    public Task<TourRobotReservation?> FindActiveReservationAsync(Guid id, CancellationToken ct) =>
        db.TourRobotReservations.SingleOrDefaultAsync(r => r.TourId == id && r.ReleasedAt == null, ct);

    public async Task<DateTimeOffset?> EndHoldAsync(Guid tourId, DateTimeOffset endedAt, CancellationToken ct)
    {
        var hold = await FindActiveReservationAsync(tourId, ct);
        if (hold is null) return null;
        // CK_TourRobotReservations_Window needs EndsAt > StartsAt, even for a Tour that ends the second it starts.
        var endsAt = endedAt > hold.StartsAt ? endedAt : hold.StartsAt.AddSeconds(1);
        if (endsAt >= hold.EndsAt) return null;
        var previous = hold.EndsAt;
        hold.EndsAt = endsAt;
        return previous;
    }

    public Task<bool> HasRobotTourNeedingAssistanceAsync(Guid robotId, Guid? exceptTourId, CancellationToken ct) =>
        db.Tours.AsNoTracking().AnyAsync(t => t.OperationalStatus == "NEEDS_ASSISTANCE" && t.Id != exceptTourId &&
            (db.Robots.Any(r => r.Id == robotId && r.CurrentTourId == t.Id) || (t.AssignedRobotId == robotId && t.State == "RUNNING")), ct);

    public Task<bool> HasOpenCommandAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.RobotId == robotId && c.IsOpen, ct);

    public async Task<TourViewerPresence> GetViewerPresenceAsync(Guid tourId, DateTimeOffset now, CancellationToken ct)
    {
        var rows = db.RosterRows.AsNoTracking().Where(row => row.Registration.TourId == tourId && row.IsActive &&
            row.ParticipationState == RosterParticipationStates.Accepted);
        return new(await rows.CountAsync(ct), await rows.CountAsync(row => row.Invitation != null && row.Invitation.RevokedAt == null &&
            row.Invitation.BrowserSessions.Any(session => session.EndedAt == null && session.ExpiresAt > now), ct));
    }

    public async Task<bool> TryClaimRobotAsync(Guid robotId, Guid tourId, DateTimeOffset now, CancellationToken ct) =>
        await db.Robots.Where(r => r.Id == robotId && r.CurrentTourId == null && !r.NeedsInspection && r.IsDispatchEnabled && r.DeactivatedAt == null)
            .ExecuteUpdateAsync(set => set.SetProperty(r => r.CurrentTourId, tourId).SetProperty(r => r.LastAssignedAt, now), ct) == 1;

    public async Task<bool> ReleaseRobotAsync(Guid robotId, Guid tourId, CancellationToken ct) =>
        await db.Robots.Where(r => r.Id == robotId && r.CurrentTourId == tourId && !r.NeedsInspection)
            .ExecuteUpdateAsync(set => set.SetProperty(r => r.CurrentTourId, (Guid?)null), ct) == 1;

    public Task<RobotCommand?> FindCommandAsync(Guid id, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, ct);

    public Task<RobotCommand?> LockCommandAsync(Guid id, CancellationToken ct) =>
        db.RobotCommands.FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE Id = {id}").SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> LockOpenGoToAsync(Guid tourId, CancellationToken ct) =>
        db.RobotCommands.FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE TourId = {tourId} AND Kind = {RobotCommandKinds.GoTo} AND IsOpen = 1").SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> LockOpenCancelAsync(Guid goToId, CancellationToken ct) =>
        db.RobotCommands.FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE TargetCommandId = {goToId} AND IsOpen = 1").SingleOrDefaultAsync(ct);

    public Task<bool> HasOpenCancelAsync(Guid goToId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().AnyAsync(c => c.TargetCommandId == goToId && c.IsOpen, ct);

    public async Task<IReadOnlyList<RobotCommand>> ListOpenCommandsAsync(CancellationToken ct) =>
        await db.RobotCommands.AsNoTracking().Where(c => c.IsOpen).ToArrayAsync(ct);

    public Task<Guid?> FindOpenCommandTourAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().Where(c => c.RobotId == robotId && c.IsOpen && c.TourId != null).Select(c => c.TourId).FirstOrDefaultAsync(ct);

    public Task<RobotCommand?> LockOpenLoadMapAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.FromSqlInterpolated($"SELECT * FROM dbo.RobotCommands WITH (UPDLOCK, ROWLOCK) WHERE RobotId = {robotId} AND Kind = {RobotCommandKinds.LoadMap} AND IsOpen = 1").SingleOrDefaultAsync(ct);

    public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.RobotId == robotId && c.Kind == RobotCommandKinds.LoadMap && c.IsOpen, ct);

    public async Task RecordMapLoadSuccessAsync(Guid robotId, Guid? mapVersionId, byte[]? packageSha256, DateTimeOffset now, CancellationToken ct)
    {
        var row = await db.RobotMapLoads.SingleOrDefaultAsync(x => x.RobotId == robotId, ct);
        if (row is null)
        {
            row = new RobotMapLoad { RobotId = robotId };
            db.RobotMapLoads.Add(row);
        }
        row.LoadedMapVersionId = mapVersionId;
        row.LoadedPackageSha256 = mapVersionId is null ? null : packageSha256;
        row.MapLoadedAt = mapVersionId is null ? null : now;
        row.LastMapLoadErrorCode = null;
        row.LastMapLoadErrorAt = null;
        row.UpdatedAt = now;
    }

    public async Task RecordMapLoadFailureAsync(Guid robotId, string reasonCode, DateTimeOffset now, CancellationToken ct)
    {
        var row = await db.RobotMapLoads.SingleOrDefaultAsync(x => x.RobotId == robotId, ct);
        if (row is null)
        {
            row = new RobotMapLoad { RobotId = robotId };
            db.RobotMapLoads.Add(row);
        }
        // Keep LoadedMapVersionId/LoadedPackageSha256/MapLoadedAt intact: robot keeps its previous map on failure.
        row.LastMapLoadErrorCode = reasonCode;
        row.LastMapLoadErrorAt = now;
        row.UpdatedAt = now;
    }

    public async Task<IReadOnlyList<Guid>> ListRunningTourIdsAsync(CancellationToken ct) =>
        await db.Tours.AsNoTracking().Where(t => t.State == TourRuntime.Running).Select(t => t.Id).ToArrayAsync(ct);

    public async Task<IReadOnlyList<Guid>> ListOverdueUnstartedTourIdsAsync(DateTimeOffset now, TimeSpan startLateLimit, CancellationToken ct)
    {
        // The hold never ends before the Start window closes, so that bound alone narrows the scan in SQL.
        var startedBy = now - startLateLimit;
        var candidates = await db.Tours.AsNoTracking()
            .Where(t => (t.State == "SCHEDULED" || t.State == "READY") && t.ScheduledStartAt <= startedBy)
            .Select(t => new
            {
                t.Id, t.ScheduledStartAt,
                EndsAt = t.TourRobotReservations.Where(r => r.ReleasedAt == null).Select(r => (DateTimeOffset?)r.EndsAt).FirstOrDefault()
            }).ToArrayAsync(ct);
        return candidates.Select(t => (t.Id, HoldEndsAt: TourAutoCancel.HoldEndsAt(t.ScheduledStartAt, t.EndsAt, startLateLimit)))
            .Where(t => t.HoldEndsAt <= now).OrderBy(t => t.HoldEndsAt).ThenBy(t => t.Id).Select(t => t.Id).ToArray();
    }

    public async Task<IReadOnlyList<Guid>> ListToursWithExpirableDecisionsAsync(DateTimeOffset expiresAtOrBefore, CancellationToken ct)
    {
        var scheduledBy = expiresAtOrBefore + TourSchedule.PendingDecisionClose;
        return await db.Tours.AsNoTracking().Where(t => !t.IsShortNotice && (t.State == "SCHEDULED" || t.State == "READY") && t.ScheduledStartAt <= scheduledBy &&
                t.GroupRegistrations.SelectMany(r => r.RosterRows).Any(row => row.IsActive &&
                    (row.ParticipationState == RosterParticipationStates.Pending ||
                     row.EmailChangeRequests.Any(request => request.State == RosterParticipationStates.Pending))))
            .OrderBy(t => t.ScheduledStartAt).ThenBy(t => t.Id).Select(t => t.Id).ToArrayAsync(ct);
    }

    public async Task<IReadOnlyList<RosterRow>> LoadPendingRowsAsync(Guid tourId, CancellationToken ct) =>
        await db.RosterRows.Include(row => row.Registration).ThenInclude(registration => registration.RosterRows)
            .Where(row => row.Registration.TourId == tourId && row.IsActive &&
                row.ParticipationState == RosterParticipationStates.Pending).ToArrayAsync(ct);

    public async Task<IReadOnlyList<RosterEmailChangeRequest>> LoadPendingEmailChangesAsync(Guid tourId, CancellationToken ct) =>
        await db.RosterEmailChangeRequests.Include(request => request.RosterRow).Where(request => request.State == RosterParticipationStates.Pending &&
            request.RosterRow.IsActive && request.RosterRow.Registration.TourId == tourId).ToArrayAsync(ct);

    public Task LockAccountAsync(Guid userId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"DECLARE @id uniqueidentifier; SELECT @id = Id FROM dbo.Users WITH (UPDLOCK, ROWLOCK) WHERE Id = {userId};", ct);

    public Task MarkRobotNeedsInspectionAsync(Guid robotId, CancellationToken ct) =>
        db.Robots.Where(r => r.Id == robotId).ExecuteUpdateAsync(set => set.SetProperty(r => r.NeedsInspection, true), ct);

    // ADR-0104: the configuration version, not the row version, plus the hold the handler checked: telemetry rewrites the
    // row every few seconds, and a Tour claim (a separate conditional UPDATE) changes CurrentTourId without a config change.
    public async Task<bool> ReleaseInspectionAsync(Guid robotId, int expectedConfigVersion, Guid? heldTourId, CancellationToken ct) =>
        await db.Robots.Where(r => r.Id == robotId && r.ConfigVersion == expectedConfigVersion && r.CurrentTourId == heldTourId)
            .ExecuteUpdateAsync(set => set
                .SetProperty(r => r.ConfigVersion, r => r.ConfigVersion + 1)
                .SetProperty(r => r.CurrentTourId, (Guid?)null)
                .SetProperty(r => r.NeedsInspection, false), ct) == 1;

    public async Task<bool> SetDispatchEnabledAsync(Guid robotId, int? expectedConfigVersion, bool enabled, CancellationToken ct)
    {
        var target = db.Robots.Where(r => r.Id == robotId);
        if (expectedConfigVersion is { } expected) target = target.Where(r => r.ConfigVersion == expected);
        return await target.ExecuteUpdateAsync(set => set
            .SetProperty(r => r.ConfigVersion, r => r.ConfigVersion + 1)
            .SetProperty(r => r.IsDispatchEnabled, enabled), ct) == 1;
    }

    public Task<AuditLog?> FindRobotRequestAsync(Guid actor, Guid requestId, CancellationToken ct) =>
        db.AuditLogs.AsNoTracking().SingleOrDefaultAsync(a => a.ActorUserId == actor && a.CorrelationId == requestId &&
            a.EntityType == "Robot" && (a.Action == TourLifecycleEvents.InspectionReleased || a.Action == TourLifecycleEvents.DispatchChanged), ct);

    public Task<RobotCommand?> FindLegCommandAsync(Guid legId, CancellationToken ct) =>
        db.RobotCommands.AsNoTracking().SingleOrDefaultAsync(c => c.LegId == legId && c.Kind == RobotCommandKinds.GoTo, ct);

    public Task<TourEvent?> FindCommandEventAsync(Guid commandId, string eventType, CancellationToken ct) =>
        db.TourEvents.AsNoTracking().Where(e => e.CommandId == commandId && e.EventType == eventType).OrderBy(e => e.Id).FirstOrDefaultAsync(ct);

    public async Task<TourTargetView> GetTargetAsync(Guid id, CancellationToken ct)
    {
        var operatorUser = await db.Tours.AsNoTracking().Where(t => t.Id == id && t.OperatorUserId != null)
            .Select(t => new RouteTestParticipantView(t.OperatorUser!.Id, t.OperatorUser.FullName, t.OperatorUser.Username))
            .SingleOrDefaultAsync(ct);
        // A cancelled Tour shows the reservation it released, the newest row by time.
        var reservation = await db.TourRobotReservations.AsNoTracking().Where(r => r.TourId == id)
            .OrderByDescending(r => r.ReservedAt).ThenBy(r => r.Id)
            .Select(r => new TourReservationView(r.Robot.RobotCode, r.StartsAt, r.EndsAt, r.MeasuredDurationSeconds, r.ReleasedAt,
                r.ExpectedDurationSeconds ?? r.MeasuredDurationSeconds))
            .FirstOrDefaultAsync(ct);
        return new(operatorUser, reservation);
    }

    public void Add(Tour tour) => db.Tours.Add(tour);
    public void Add(TourRobotReservation reservation) => db.TourRobotReservations.Add(reservation);
    public void Add(RobotCommand command) => db.RobotCommands.Add(command);
    public void AddAudit(AuditLog audit) => db.AuditLogs.Add(audit);
    public void AddEvent(TourEvent tourEvent) => db.TourEvents.Add(tourEvent);
    public void AddRouteChangeEvent(Tour tour, Guid previousRouteId, Guid actor, DateTimeOffset now) => db.TourEvents.Add(new TourEvent
    {
        TourId = tour.Id, RouteId = previousRouteId, ActorUserId = actor, OccurredAt = now,
        EventType = "TOUR_ROUTE_CHANGED", ReasonCode = "CONFIGURATION_UPDATED"
    });
}
