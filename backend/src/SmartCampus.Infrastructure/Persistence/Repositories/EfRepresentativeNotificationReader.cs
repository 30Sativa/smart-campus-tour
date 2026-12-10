using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Representative.Queries.Notifications;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>
/// Reads the newest decision audit rows on the Tours the Representative registered for, keeps only those whose
/// invitation or email-change request belongs to one of the Representative's own registrations, and names each one
/// in a batched read. <c>AuditLogs.EntityId</c> is text, so targets are parsed here rather than joined in SQL.
/// </summary>
public sealed class EfRepresentativeNotificationReader(ApplicationDbContext db) : IRepresentativeNotificationReader
{
    /// <summary>Decision rows are rare; this bounds the read when other groups share the same Tours.</summary>
    private const int CandidateCap = 500;

    public async Task<IReadOnlyList<RepresentativeNotification>> ListLatestAsync(Guid owner, IReadOnlyList<string> actions, int size,
        CancellationToken ct)
    {
        var codes = actions.ToArray();
        var tours = db.GroupRegistrations.Where(registration => registration.RepresentativeUserId == owner).Select(registration => registration.TourId);
        var rows = await db.AuditLogs.AsNoTracking()
            .Where(audit => codes.Contains(audit.Action) && audit.TourId != null && tours.Contains(audit.TourId.Value) &&
                audit.ActorUserId != owner)
            .OrderByDescending(audit => audit.OccurredAt).ThenByDescending(audit => audit.Id)
            .Take(CandidateCap)
            .Select(audit => new
            {
                audit.Id, audit.OccurredAt, audit.Action, audit.ResultCode, audit.EntityType, audit.EntityId,
                // Only a rejected request (new code or resend) carries a fixed reason code worth showing; no other DataJson is read.
                Data = (audit.Action == RepresentativeNotificationActions.ReissueRequestDecided ||
                    audit.Action == RepresentativeNotificationActions.ResendRequestDecided) && audit.ResultCode == "REJECTED" ? audit.DataJson : null,
            })
            .ToListAsync(ct);

        Guid[] IdsOf(string entityType) => rows.Where(row => row.EntityType == entityType)
            .Select(row => Guid.TryParse(row.EntityId, out var id) ? id : Guid.Empty)
            .Where(id => id != Guid.Empty).Distinct().ToArray();

        var invitationIds = IdsOf(InvitationEntity);
        var invitations = await db.Invitations.AsNoTracking()
            .Where(invitation => invitationIds.Contains(invitation.Id) && invitation.RosterRow.Registration.RepresentativeUserId == owner)
            .Select(invitation => new Target(invitation.Id, invitation.RosterRow.RegistrationId, invitation.RosterRow.Registration.Tour.Name,
                invitation.RosterRow.Registration.Tour.ScheduledStartAt, invitation.RosterRow.Registration.GroupName, invitation.RosterRow.DisplayName))
            .ToDictionaryAsync(target => target.EntityId, ct);
        var changeIds = IdsOf(EmailChangeEntity);
        var changes = await db.RosterEmailChangeRequests.AsNoTracking()
            .Where(change => changeIds.Contains(change.Id) && change.RosterRow.Registration.RepresentativeUserId == owner)
            .Select(change => new Target(change.Id, change.RosterRow.RegistrationId, change.RosterRow.Registration.Tour.Name,
                change.RosterRow.Registration.Tour.ScheduledStartAt, change.RosterRow.Registration.GroupName, change.RosterRow.DisplayName))
            .ToDictionaryAsync(target => target.EntityId, ct);

        // Approving a request reissues the code in the same commit: the decision row already says so.
        var approvedAt = rows.Where(row => row.Action == RepresentativeNotificationActions.ReissueRequestDecided && row.ResultCode == "ACCEPTED")
            .Select(row => (row.EntityId, row.OccurredAt)).ToHashSet();

        return rows
            .Where(row => !(row.Action == RepresentativeNotificationActions.InvitationReissued && approvedAt.Contains((row.EntityId, row.OccurredAt))))
            .Select(row =>
            {
                Guid.TryParse(row.EntityId, out var entityId);
                var target = row.EntityType switch
                {
                    InvitationEntity => invitations.GetValueOrDefault(entityId),
                    EmailChangeEntity => changes.GetValueOrDefault(entityId),
                    _ => null,
                };
                return target is null ? null : new RepresentativeNotification(row.Id, row.OccurredAt, row.Action, row.ResultCode,
                    target.RegistrationId, target.TourName, target.TourStartAt, target.GroupName, target.RowName, Reason(row.Data));
            })
            .OfType<RepresentativeNotification>()
            .Take(size)
            .ToArray();
    }

    private static string? Reason(string? data)
    {
        if (data is null) return null;
        try
        {
            var json = JsonSerializer.Deserialize<JsonElement>(data);
            return json.ValueKind == JsonValueKind.Object && json.TryGetProperty("reason", out var reason) && reason.ValueKind == JsonValueKind.String
                ? reason.GetString() : null;
        }
        catch (JsonException) { return null; }
    }

    private const string InvitationEntity = "Invitation";
    private const string EmailChangeEntity = "RosterEmailChangeRequest";

    private sealed record Target(Guid EntityId, Guid RegistrationId, string TourName, DateTimeOffset TourStartAt, string GroupName, string? RowName);
}
