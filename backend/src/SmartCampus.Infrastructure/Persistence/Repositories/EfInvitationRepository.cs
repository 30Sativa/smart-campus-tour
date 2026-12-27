using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.Invitations.Models;
using SmartCampus.Application.Features.Tours.Cancellation;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfInvitationRepository(ApplicationDbContext context) : IInvitationRepository
{
    public async Task<IReadOnlyList<Invitation>> LoadAsync(Guid registrationId, CancellationToken ct) =>
        await context.Invitations.Include(i => i.RosterRow).ThenInclude(r => r.Registration)
            .Include(i => i.BrowserSessions.Where(s => s.EndedAt == null))
            .Where(i => i.RosterRow.RegistrationId == registrationId).ToArrayAsync(ct);
    public async Task<IReadOnlyList<Invitation>> LoadForTourCancellationAsync(Guid tourId, CancellationToken ct) =>
        await context.Invitations.Where(i => i.RosterRow.Registration.TourId == tourId &&
                (i.RevokedAt == null || i.BrowserSessions.Any(s => s.EndedAt == null)))
            .Include(i => i.BrowserSessions.Where(s => s.EndedAt == null)).ToArrayAsync(ct);
    public Task<Invitation?> FindInvitationAsync(Guid id, CancellationToken ct) =>
        context.Invitations.Include(i => i.RosterRow).ThenInclude(r => r.Registration)
            .SingleOrDefaultAsync(i => i.Id == id, ct);
    public void Add(Invitation invitation) => context.Invitations.Add(invitation);
    public async Task<bool> HashExistsAsync(byte[] hash, CancellationToken ct) =>
        context.Invitations.Local.Any(i => i.AccessCodeHash.AsSpan().SequenceEqual(hash)) ||
        await context.Invitations.AnyAsync(i => i.AccessCodeHash == hash, ct);
    public void AddAudit(AuditLog audit) => context.AuditLogs.Add(audit);
    public Task<AuditLog?> FindRequestAsync(Guid requestId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().Where(a => a.CorrelationId == requestId && a.Action.StartsWith("INVITATION_"))
            .FirstOrDefaultAsync(ct);
    public Task<AuditLog?> LatestSendAsync(Guid invitationId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().Where(a => a.EntityId == invitationId.ToString("D") && a.Action == InvitationAudit.Requested)
            .OrderByDescending(a => a.Id).FirstOrDefaultAsync(ct);
    public Task<AuditLog?> LatestReissueAuditAsync(Guid invitationId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" && a.EntityId == invitationId.ToString("D") &&
                (a.Action == InvitationReissueRequests.Requested || a.Action == InvitationReissueRequests.Decided))
            .OrderByDescending(a => a.Id).FirstOrDefaultAsync(ct);
    public async Task<IReadOnlyList<PendingReissueRequest>> PendingReissueRequestsAsync(CancellationToken ct)
    {
        var requests = await context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" &&
                a.Action == InvitationReissueRequests.Requested && !context.AuditLogs.Any(newer =>
                    newer.EntityType == a.EntityType && newer.EntityId == a.EntityId && newer.Id > a.Id &&
                    (newer.Action == InvitationReissueRequests.Requested || newer.Action == InvitationReissueRequests.Decided)))
            .OrderBy(a => a.Id).ToArrayAsync(ct);
        var ids = requests.Select(a => Guid.Parse(a.EntityId)).ToArray();
        var invitations = await context.Invitations.AsNoTracking().Include(i => i.RosterRow).ThenInclude(r => r.Registration)
            .ThenInclude(g => g.Tour).Where(i => ids.Contains(i.Id) && i.RosterRow.IsActive).ToDictionaryAsync(i => i.Id, ct);
        return requests.Where(a => invitations.ContainsKey(Guid.Parse(a.EntityId)))
            .Select(a => new PendingReissueRequest(a, invitations[Guid.Parse(a.EntityId)]))
            .Where(p => InvitationReissueRequests.IsPending(p.Request, p.Invitation)).ToArray();
    }
    public async Task<IReadOnlyList<DateTimeOffset>> ResendTimesAsync(Guid invitationId, Guid actor, DateTimeOffset since, CancellationToken ct) =>
        await context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" && a.EntityId == invitationId.ToString("D") &&
                a.Action == InvitationResendRequests.Resend && a.ActorUserId == actor && a.OccurredAt > since)
            .Select(a => a.OccurredAt).ToArrayAsync(ct);
    public Task<AuditLog?> LatestResendRequestAuditAsync(Guid invitationId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" && a.EntityId == invitationId.ToString("D") &&
                (a.Action == InvitationResendRequests.Requested || a.Action == InvitationResendRequests.Decided))
            .OrderByDescending(a => a.Id).FirstOrDefaultAsync(ct);
    public async Task<IReadOnlyList<PendingResendRequest>> PendingResendRequestsAsync(CancellationToken ct)
    {
        var requests = await context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" &&
                a.Action == InvitationResendRequests.Requested && !context.AuditLogs.Any(newer =>
                    newer.EntityType == a.EntityType && newer.EntityId == a.EntityId && newer.Id > a.Id &&
                    (newer.Action == InvitationResendRequests.Requested || newer.Action == InvitationResendRequests.Decided)))
            .OrderBy(a => a.Id).ToArrayAsync(ct);
        var ids = requests.Select(a => Guid.Parse(a.EntityId)).ToArray();
        var invitations = await context.Invitations.AsNoTracking().Include(i => i.RosterRow).ThenInclude(r => r.Registration)
            .ThenInclude(g => g.Tour).Where(i => ids.Contains(i.Id) && i.RosterRow.IsActive).ToDictionaryAsync(i => i.Id, ct);
        return requests.Where(a => invitations.ContainsKey(Guid.Parse(a.EntityId)))
            .Select(a => new PendingResendRequest(a, invitations[Guid.Parse(a.EntityId)]))
            .Where(p => InvitationResendRequests.IsPending(p.Request, p.Invitation)).ToArray();
    }
    public Task<bool> HasResultAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId && a.Action == InvitationAudit.Result, ct);
    public Task<bool> HasStartedAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId && a.Action == InvitationAudit.Started, ct);
    public Task<AuditLog?> GetAttemptAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().SingleOrDefaultAsync(a => a.CorrelationId == attemptId && a.Action == InvitationAudit.Requested, ct);
    public async Task<IReadOnlyList<EmailWorkItem>> PendingAsync(DateTimeOffset staleBefore, CancellationToken ct) =>
        await context.AuditLogs.AsNoTracking().Where(a => a.Action == InvitationAudit.Requested &&
            !context.AuditLogs.Any(result => result.CorrelationId == a.CorrelationId && result.Action == InvitationAudit.Result) &&
            (!context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == InvitationAudit.Started) ||
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == InvitationAudit.Started && start.OccurredAt < staleBefore)))
            .OrderBy(a => a.Id).Take(20).Select(a => new EmailWorkItem(a.CorrelationId!.Value,
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == InvitationAudit.Started))).ToArrayAsync(ct);

    public Task<AuditLog?> GetTourCancelNoticeAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().SingleOrDefaultAsync(a => a.CorrelationId == attemptId && a.Action == TourCancelNoticeAudit.Requested, ct);
    public Task<bool> HasTourCancelNoticeStartedAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId && a.Action == TourCancelNoticeAudit.Started, ct);
    public Task<bool> HasTourCancelNoticeResultAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId &&
            (a.Action == TourCancelNoticeAudit.Sent || a.Action == TourCancelNoticeAudit.Failed), ct);
    public async Task<IReadOnlyList<EmailWorkItem>> PendingTourCancelNoticesAsync(DateTimeOffset staleBefore, CancellationToken ct) =>
        await context.AuditLogs.AsNoTracking().Where(a => a.Action == TourCancelNoticeAudit.Requested &&
            !context.AuditLogs.Any(result => result.CorrelationId == a.CorrelationId &&
                (result.Action == TourCancelNoticeAudit.Sent || result.Action == TourCancelNoticeAudit.Failed)) &&
            (!context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == TourCancelNoticeAudit.Started) ||
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == TourCancelNoticeAudit.Started && start.OccurredAt < staleBefore)))
            .OrderBy(a => a.Id).Take(20).Select(a => new EmailWorkItem(a.CorrelationId!.Value,
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == TourCancelNoticeAudit.Started))).ToArrayAsync(ct);
    public Task<AuditLog?> GetRevokeNoticeAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().SingleOrDefaultAsync(a => a.CorrelationId == attemptId && a.Action == InvitationRevokeNotice.Requested, ct);
    public Task<bool> HasRevokeNoticeStartedAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId && a.Action == InvitationRevokeNotice.Started, ct);
    public Task<bool> HasRevokeNoticeResultAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId && a.Action == InvitationRevokeNotice.Result, ct);
    public async Task<IReadOnlyList<EmailWorkItem>> PendingRevokeNoticesAsync(DateTimeOffset staleBefore, CancellationToken ct) =>
        await context.AuditLogs.AsNoTracking().Where(a => a.Action == InvitationRevokeNotice.Requested &&
            !context.AuditLogs.Any(result => result.CorrelationId == a.CorrelationId && result.Action == InvitationRevokeNotice.Result) &&
            (!context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == InvitationRevokeNotice.Started) ||
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == InvitationRevokeNotice.Started && start.OccurredAt < staleBefore)))
            .OrderBy(a => a.Id).Take(20).Select(a => new EmailWorkItem(a.CorrelationId!.Value,
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == InvitationRevokeNotice.Started))).ToArrayAsync(ct);
    public Task<AuditLog?> GetRosterExpiryNoticeAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AsNoTracking().SingleOrDefaultAsync(a => a.CorrelationId == attemptId && a.Action == RosterExpiryNoticeAudit.Requested, ct);
    public Task<bool> HasRosterExpiryNoticeStartedAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId && a.Action == RosterExpiryNoticeAudit.Started, ct);
    public Task<bool> HasRosterExpiryNoticeResultAsync(Guid attemptId, CancellationToken ct) =>
        context.AuditLogs.AnyAsync(a => a.CorrelationId == attemptId &&
            (a.Action == RosterExpiryNoticeAudit.Sent || a.Action == RosterExpiryNoticeAudit.Failed), ct);
    public async Task<IReadOnlyList<EmailWorkItem>> PendingRosterExpiryNoticesAsync(DateTimeOffset staleBefore, CancellationToken ct) =>
        await context.AuditLogs.AsNoTracking().Where(a => a.Action == RosterExpiryNoticeAudit.Requested &&
            !context.AuditLogs.Any(result => result.CorrelationId == a.CorrelationId &&
                (result.Action == RosterExpiryNoticeAudit.Sent || result.Action == RosterExpiryNoticeAudit.Failed)) &&
            (!context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == RosterExpiryNoticeAudit.Started) ||
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == RosterExpiryNoticeAudit.Started && start.OccurredAt < staleBefore)))
            .OrderBy(a => a.Id).Take(20).Select(a => new EmailWorkItem(a.CorrelationId!.Value,
                context.AuditLogs.Any(start => start.CorrelationId == a.CorrelationId && start.Action == RosterExpiryNoticeAudit.Started))).ToArrayAsync(ct);
    public async Task<IReadOnlyList<TourCancelRecipient>> LoadTourCancelRecipientsAsync(IReadOnlyCollection<Guid> registrationIds, CancellationToken ct) =>
        await context.GroupRegistrations.AsNoTracking().Where(r => registrationIds.Contains(r.Id)).OrderBy(r => r.Id)
            .Select(r => new TourCancelRecipient(r.Id, r.ContactEmail)).ToArrayAsync(ct);

    public async Task<InvitationReadModel?> ReadAsync(Guid registrationId, Guid? owner, CancellationToken ct)
    {
        await using var snapshot = await RegistrationReadSnapshot.BeginAsync(context, registrationId, owner, ct);
        if (snapshot is null) return null;
        var registration = await context.GroupRegistrations.AsNoTracking().Include(r => r.Tour)
            .Include(r => r.RosterRows.Where(row => row.IsActive))
            .SingleAsync(r => r.Id == registrationId && (owner == null || r.RepresentativeUserId == owner), ct);
        var invitations = await context.Invitations.AsNoTracking().Include(i => i.RosterRow)
            // A removed roster row keeps its revoked invitation for audit, but it is no longer listed (or counted).
            .Where(i => i.RosterRow.RegistrationId == registrationId && i.RosterRow.IsActive).ToArrayAsync(ct);
        var ids = invitations.Select(i => i.Id.ToString("D")).ToArray();
        // At most one request and its latest outcome per invitation, regardless of historical resend count.
        var latest = context.AuditLogs.Where(a => a.EntityType == "Invitation" && ids.Contains(a.EntityId) &&
            a.Action == InvitationAudit.Requested && !context.AuditLogs.Any(newer =>
                newer.EntityType == a.EntityType && newer.EntityId == a.EntityId && newer.Action == a.Action && newer.Id > a.Id));
        var audits = await context.AuditLogs.AsNoTracking().Where(a =>
            a.EntityType == "Invitation" && ids.Contains(a.EntityId) &&
            (a.Action == InvitationAudit.Requested || a.Action == InvitationAudit.Result) &&
            latest.Any(request => request.Id == a.Id ||
                a.EntityType == "Invitation" && a.Action == InvitationAudit.Result && a.CorrelationId == request.CorrelationId &&
                !context.AuditLogs.Any(newer => newer.EntityType == a.EntityType && newer.Action == a.Action &&
                    newer.CorrelationId == a.CorrelationId && newer.Id > a.Id)))
            .OrderBy(a => a.Id).ToArrayAsync(ct);
        // ADR-0086: reissue requests and decisions are few per invitation; all of them, so the read names the latest.
        var reissue = await context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" && ids.Contains(a.EntityId) &&
            (a.Action == InvitationReissueRequests.Requested || a.Action == InvitationReissueRequests.Decided)).ToArrayAsync(ct);
        // ADR-0089: resend requests and answers, and the owner's own resends (at most a few a day each), for the limit.
        var representative = registration.RepresentativeUserId;
        var resend = await context.AuditLogs.AsNoTracking().Where(a => a.EntityType == "Invitation" && ids.Contains(a.EntityId) &&
            (a.Action == InvitationResendRequests.Requested || a.Action == InvitationResendRequests.Decided ||
                a.Action == InvitationResendRequests.Resend && a.ActorUserId == representative)).ToArrayAsync(ct);
        audits = audits.Concat(reissue).Concat(resend).OrderBy(a => a.Id).ToArray();
        // One aggregate row per invitation instead of hydrating closed-session history. Sessions are never deleted
        // and reissue keeps the Invitation row, so MIN(CreatedAt) is the first entry across reissues. LastSeenAt only
        // moves forward and sessions are sequential (UX_BrowserSessions_OneOpen), so MAX is the latest session's.
        var sessions = await context.BrowserSessions.AsNoTracking()
            .Where(s => s.Invitation.RosterRow.RegistrationId == registrationId)
            .GroupBy(s => s.InvitationId)
            .Select(g => new {
                InvitationId = g.Key,
                FirstEnteredAt = g.Min(s => s.CreatedAt),
                LastSeenAt = g.Max(s => s.LastSeenAt),
                UnendedLastSeenAt = g.Where(s => s.EndedAt == null).Max(s => s.LastSeenAt),
                UnendedExpiresAt = g.Where(s => s.EndedAt == null).Max(s => (DateTimeOffset?)s.ExpiresAt)
            })
            .ToDictionaryAsync(row => row.InvitationId, row => new ViewerSessionSummary(row.FirstEnteredAt, row.LastSeenAt,
                row.UnendedLastSeenAt, row.UnendedExpiresAt), ct);
        return new(invitations, registration.Tour, registration, audits, sessions);
    }
}
