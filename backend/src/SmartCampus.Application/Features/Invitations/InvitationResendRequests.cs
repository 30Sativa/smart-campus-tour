using System.Text.Json;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

/// <summary>
/// ADR-0089: the owning Representative resends one invitation at most <see cref="Limit"/> times in <see cref="Window"/>;
/// past that they ask Staff, who resend (approve) or reject. Requests and answers are append-only audit rows on the
/// invitation, like ADR-0086, and the newest of them says the state. Reasons are fixed codes, never free text.
/// </summary>
public static class InvitationResendRequests
{
    public const int Limit = 3;
    public static readonly TimeSpan Window = TimeSpan.FromHours(24);
    /// <summary>The audit action of a manual resend (<c>"INVITATION_" + operation</c> in ManageInvitationCommand).</summary>
    public const string Resend = "INVITATION_RESEND";
    public const string Requested = "INVITATION_RESEND_REQUESTED";
    public const string Decided = "INVITATION_RESEND_REQUEST_DECIDED";
    public static readonly IReadOnlySet<string> RejectReasons = new HashSet<string>(StringComparer.Ordinal)
        { "ALREADY_SENT", "STAFF_WILL_CONTACT", "OTHER" };

    /// <summary>The Representative's resends still counted at <paramref name="now"/>, oldest first.</summary>
    public static DateTimeOffset[] Counted(IEnumerable<DateTimeOffset> resends, DateTimeOffset now) =>
        resends.Where(at => at > now - Window).Order().ToArray();

    public static int Left(IReadOnlyCollection<DateTimeOffset> counted) => Math.Max(0, Limit - counted.Count);

    /// <summary>When the next resend frees up, or null while some are left.</summary>
    public static DateTimeOffset? ResetAt(IReadOnlyList<DateTimeOffset> counted) =>
        counted.Count >= Limit ? counted[counted.Count - Limit] + Window : null;

    /// <summary>The newest request/answer row is an open request for the invitation's current code.</summary>
    public static bool IsPending(AuditLog? latest, Invitation invitation) =>
        latest?.Action == Requested && InvitationAudit.Version(latest) == invitation.AccessVersion;

    /// <summary>The latest request of one invitation and its outcome; <paramref name="audits"/> are that invitation's rows in Id order.</summary>
    public static ResendRequestView? View(IEnumerable<AuditLog> audits, Invitation invitation)
    {
        var rows = audits.Where(a => a.Action is Requested or Decided).ToArray();
        var request = rows.LastOrDefault(a => a.Action == Requested);
        if (request is null) return null;
        var decision = rows.LastOrDefault(a => a.Action == Decided && a.Id > request.Id);
        var state = decision?.ResultCode ?? (InvitationAudit.Version(request) == invitation.AccessVersion ? "PENDING" : "RESOLVED");
        return new(state, request.OccurredAt, decision?.OccurredAt, decision?.ResultCode == "REJECTED" ? Reason(decision) : null);
    }

    public static AuditLog Request(Invitation invitation, Guid tour, Guid actor, Guid requestId, DateTimeOffset now) =>
        InvitationAudit.Create(tour, actor, Requested, invitation.Id.ToString("D"), requestId, now, "PENDING",
            new { accessVersion = invitation.AccessVersion });

    /// <summary><paramref name="result"/> is ACCEPTED, REJECTED or WITHDRAWN.</summary>
    public static AuditLog Decide(Invitation invitation, Guid tour, Guid actor, Guid correlation, string result, string? reason,
        DateTimeOffset now) =>
        InvitationAudit.Create(tour, actor, Decided, invitation.Id.ToString("D"), correlation, now, result,
            reason is null ? null : new { reason });

    public static string? Reason(AuditLog audit) =>
        audit.DataJson is null ? null : JsonSerializer.Deserialize<JsonElement>(audit.DataJson).TryGetProperty("reason", out var r) ? r.GetString() : null;
}

public sealed record ResendRequestView(string State, DateTimeOffset RequestedAt, DateTimeOffset? DecidedAt, string? RejectReason);
/// <summary>A pending request with its invitation, roster row, registration and Tour loaded (read-only).</summary>
public sealed record PendingResendRequest(AuditLog Request, Invitation Invitation);
