using System.Text.Json;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

/// <summary>
/// ADR-0086: a Representative asks Staff for a new code; Staff approve with /reissue or reject. Both are append-only
/// audit rows on the invitation, and the newest of them says the state. Reasons are fixed codes, never free text,
/// so no personal data reaches the audit log.
/// </summary>
public static class InvitationReissueRequests
{
    public const string Requested = "INVITATION_REISSUE_REQUESTED";
    public const string Decided = "INVITATION_REISSUE_REQUEST_DECIDED";
    public static readonly IReadOnlySet<string> Reasons = new HashSet<string>(StringComparer.Ordinal)
        { "CODE_LEAKED", "DEVICE_CONFLICT", "CODE_NOT_WORKING", "OTHER" };
    public static readonly IReadOnlySet<string> RejectReasons = new HashSet<string>(StringComparer.Ordinal)
        { "CODE_STILL_VALID", "STAFF_WILL_CONTACT", "OTHER" };

    /// <summary>The newest request/decision row is an open request for the invitation's current code.</summary>
    public static bool IsPending(AuditLog? latest, Invitation invitation) =>
        latest?.Action == Requested && InvitationAudit.Version(latest) == invitation.AccessVersion;

    /// <summary>The latest request of one invitation and its outcome; <paramref name="audits"/> are that invitation's rows in Id order.</summary>
    public static ReissueRequestView? View(IEnumerable<AuditLog> audits, Invitation invitation)
    {
        var rows = audits.Where(a => a.Action is Requested or Decided).ToArray();
        var request = rows.LastOrDefault(a => a.Action == Requested);
        if (request is null) return null;
        var decision = rows.LastOrDefault(a => a.Action == Decided && a.Id > request.Id);
        // A code changed some other way (an accepted email change) answers the request without a decision row.
        var state = decision?.ResultCode ?? (InvitationAudit.Version(request) == invitation.AccessVersion ? "PENDING" : "RESOLVED");
        return new(state, Reason(request), request.OccurredAt, decision?.OccurredAt,
            decision?.ResultCode == "REJECTED" ? Reason(decision) : null);
    }

    public static AuditLog Request(Invitation invitation, Guid tour, Guid actor, Guid requestId, string reason, DateTimeOffset now) =>
        InvitationAudit.Create(tour, actor, Requested, invitation.Id.ToString("D"), requestId, now, "PENDING",
            new { reason, accessVersion = invitation.AccessVersion });

    public static AuditLog Decide(Invitation invitation, Guid tour, Guid actor, Guid correlation, bool accepted, string? reason,
        DateTimeOffset now) =>
        InvitationAudit.Create(tour, actor, Decided, invitation.Id.ToString("D"), correlation, now,
            accepted ? "ACCEPTED" : "REJECTED", reason is null ? null : new { reason });

    public static string Reason(AuditLog audit) =>
        JsonSerializer.Deserialize<JsonElement>(audit.DataJson!).GetProperty("reason").GetString()!;
}

public sealed record ReissueRequestView(string State, string Reason, DateTimeOffset RequestedAt, DateTimeOffset? DecidedAt,
    string? RejectReason);
/// <summary>A pending request with its invitation, roster row, registration and Tour loaded (read-only).</summary>
public sealed record PendingReissueRequest(AuditLog Request, Invitation Invitation);
