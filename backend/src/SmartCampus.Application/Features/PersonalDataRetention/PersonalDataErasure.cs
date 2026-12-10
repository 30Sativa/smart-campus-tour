using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.PersonalDataRetention;

/// <summary>
/// ADR-0077 (FR-40d / NS-07): what erasing a Tour's viewer personal data writes. NOT NULL columns get fixed neutral values
/// that are the same for every row, so nothing about the person can be read back; rows, ids, states and counts stay, so
/// the engagement report (ADR-0071) and the audit history keep their numbers.
/// </summary>
public static class PersonalDataErasure
{
    public const string AuditAction = "PERSONAL_DATA_ERASED";
    public const string ErasedName = "Đã xoá dữ liệu cá nhân";
    // RFC 2606 reserves .invalid: no mail can ever be delivered to these.
    public const string ErasedEmail = "erased@erased.invalid";
    // CK_RosterEmailChangeRequests_DifferentEmail needs the two sides to differ.
    public const string ErasedCurrentEmail = "erased-current@erased.invalid";
    public const string ErasedProposedEmail = "erased-proposed@erased.invalid";

    public sealed record Counts(int Registrations, int Rows, int EmailChanges, int Invitations, int SessionsClosed);

    /// <summary>
    /// Replaces the personal fields of every row of these registrations and makes their access codes unusable: the
    /// invitation is revoked, open sessions are closed and the stored protected code (kept only to resend it) is emptied.
    /// The School Representative's account and the registration's contact fields are not viewer rows and stay.
    /// </summary>
    public static Counts Apply(IReadOnlyList<GroupRegistration> registrations, DateTimeOffset now)
    {
        int rows = 0, emailChanges = 0, invitations = 0, sessions = 0;
        foreach (var registration in registrations)
        {
            // It may copy a row's review reason (ReviewRosterRowCommand), which can name the viewer.
            registration.RejectionReason = null;
            foreach (var row in registration.RosterRows)
            {
                rows++;
                row.DisplayName = ErasedName;
                row.Email = ErasedEmail;
                row.ClassName = null;
                row.ReviewReason = null;
                row.UpdatedAt = now;
                foreach (var request in row.EmailChangeRequests)
                {
                    emailChanges++;
                    request.CurrentEmail = ErasedCurrentEmail;
                    request.ProposedEmail = ErasedProposedEmail;
                    request.ReviewReason = null;
                }
                if (row.Invitation is not { } invitation) continue;
                invitations++;
                sessions += invitation.BrowserSessions.Count(session => session.EndedAt is null);
                Invitations.InvitationIssuer.CloseSessions(invitation, now);
                invitation.RevokedAt ??= now;
                invitation.AccessCodeProtected = [];
            }
        }
        return new(registrations.Count, rows, emailChanges, invitations, sessions);
    }
}
