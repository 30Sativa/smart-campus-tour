using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Queries.GetInvitations;

public sealed record GetInvitationsQuery(Guid RegistrationId, Guid? Owner) : IQuery<InvitationDetails>;
public sealed class GetInvitationsQueryHandler(IInvitationRepository repository, InvitationSettings settings, TimeProvider clock)
    : IRequestHandler<GetInvitationsQuery, InvitationDetails>
{
    public async Task<InvitationDetails> Handle(GetInvitationsQuery query, CancellationToken ct)
    {
        var read = await repository.ReadAsync(query.RegistrationId, query.Owner, ct) ?? throw new NotFoundException("Không tìm thấy đăng ký.");
        var now = clock.GetUtcNow();
        // ADR-0083: only Staff revokes or reissues; a Representative (Owner set) may only resend.
        var staff = query.Owner is null;
        var items = read.Invitations.OrderBy(i => i.RosterRow.RowNumber).Select(i => {
            var latest = read.Audits.LastOrDefault(a => a.EntityId == i.Id.ToString("D") && a.Action == InvitationAudit.Requested);
            var result = latest is null ? null : read.Audits.LastOrDefault(a => a.CorrelationId == latest.CorrelationId && a.Action == InvitationAudit.Result);
            var send = settings.Enabled && InvitationPolicy.CanSend(read.Tour, read.Registration, i, now);
            var cooldown = latest is null || latest.OccurredAt.AddSeconds(60) <= now;
            var sessions = read.Sessions.GetValueOrDefault(i.Id);
            var reissue = InvitationReissueRequests.View(read.Audits.Where(a => a.EntityId == i.Id.ToString("D")), i);
            var reissuable = settings.Enabled && InvitationPolicy.CanReissue(read.Tour, read.Registration, i, now);
            // ADR-0089: the Representative's own resends in the last 24 hours, and their request to Staff past the limit.
            var counted = InvitationResendRequests.Counted(read.Audits.Where(a => a.EntityId == i.Id.ToString("D") &&
                a.Action == InvitationResendRequests.Resend && a.ActorUserId == read.Registration.RepresentativeUserId).Select(a => a.OccurredAt), now);
            var left = InvitationResendRequests.Left(counted);
            var resend = InvitationResendRequests.View(read.Audits.Where(a => a.EntityId == i.Id.ToString("D")), i);
            // EndedAt IS NULL but past ExpiresAt (idle close not run yet) is not open: it reports LEFT.
            // Ending or cancelling a Tour does not close its sessions; once the viewer can no longer enter, report LEFT.
            var open = sessions?.UnendedExpiresAt is { } leaseEnd && ViewerReconnectPolicy.IsOpen(null, leaseEnd, now) &&
                InvitationPolicy.CanEnter(read.Tour, read.Registration, i, now);
            return new InvitationItem(i.Id, i.RosterRow.RowNumber, i.RosterRow.RowType, i.RosterRow.DisplayName, i.RosterRow.Email,
                Convert.ToBase64String(i.RowVersion), i.AccessVersion, i.ExpiresAt, i.RevokedAt,
                result?.ResultCode ?? (latest is null ? "NOT_REQUESTED" : "PENDING"), latest?.OccurredAt,
                send && cooldown && (staff || left > 0), staff && cooldown && reissuable,
                staff && settings.Enabled && InvitationPolicy.CanRevoke(read.Tour, read.Registration, i, now),
                ViewerReconnectPolicy.Presence(sessions is not null, open, sessions?.UnendedLastSeenAt, now),
                sessions?.FirstEnteredAt, sessions?.LastSeenAt, open ? sessions!.UnendedExpiresAt : null,
                // ADR-0086: the Representative asks for a new code; Staff approve with reissue or reject.
                reissue, !staff && reissuable && reissue?.State != "PENDING", staff && settings.Enabled && reissue?.State == "PENDING",
                resend, staff ? null : left, staff ? null : InvitationResendRequests.ResetAt(counted),
                !staff && send && left == 0 && resend?.State != "PENDING", staff && settings.Enabled && resend?.State == "PENDING");
        }).ToArray();
        var missing = read.Registration.RosterRows.Any(r => r.IsActive &&
            r.ParticipationState == RosterParticipationStates.Accepted && read.Invitations.All(i => i.RosterRowId != r.Id));
        return new(settings.Enabled, settings.Enabled &&
            read.Tour.State is "SCHEDULED" or "READY" or "RUNNING" && missing &&
            read.Tour.ScheduledStartAt.AddHours(settings.ExpiryHoursAfterStart) > now, items);
    }
}
