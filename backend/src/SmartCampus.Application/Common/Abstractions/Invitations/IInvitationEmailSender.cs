namespace SmartCampus.Application.Common.Abstractions.Invitations;

/// <summary>External delivery after claim commit; SQL transaction ownership stays with the Application pipeline.</summary>
public interface IInvitationEmailSender
{
    /// <summary>
    /// Submits one attempt using AttemptId for provider idempotency. Cancellation/timeout can follow
    /// provider acceptance, so an uncertain attempt must not be automatically retransmitted.
    /// </summary>
    Task<EmailSendResult> SendAsync(InvitationEmail email, CancellationToken ct);
    /// <summary>Same delivery contract as <see cref="SendAsync"/>, for a notice that a Tour was cancelled.</summary>
    Task<EmailSendResult> SendTourCancelledAsync(TourCancelEmail email, CancellationToken ct);
    /// <summary>Same delivery contract as <see cref="SendAsync"/>, for items that expired at T-24h (BR-05).</summary>
    Task<EmailSendResult> SendRosterExpiredAsync(RosterExpiredEmail email, CancellationToken ct);
    /// <summary>Same delivery contract as <see cref="SendAsync"/>, for a notice that the recipient's code was revoked.</summary>
    Task<EmailSendResult> SendInvitationRevokedAsync(InvitationRevokedEmail email, CancellationToken ct);
}
