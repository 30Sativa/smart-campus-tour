using SmartCampus.Application.Features.Tours.Commands.DeliverRosterExpiryNotice;

namespace SmartCampus.Api.BackgroundServices;

/// <summary>Sends committed T-24h notices: claim, send outside SQL, record in a fresh scope.</summary>
public sealed class RosterExpiryNoticeDispatcher(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<RosterExpiryNoticeDispatcher> logger)
{
    public Task DispatchPendingAsync(CancellationToken ct) =>
        NoticeBatchDispatcher.DispatchPendingAsync(
            scopes,
            clock,
            logger,
            "Roster expiry notice",
            (repo, staleBefore, token) => repo.PendingRosterExpiryNoticesAsync(staleBefore, token),
            (sender, work, token) => sender.Send(new ClaimRosterExpiryNoticeCommand(work.AttemptId, work.Interrupted), token),
            (emailSender, email, token) => emailSender.SendRosterExpiredAsync(email, token),
            email => email.RegistrationId,
            (registrationId, status, code) => new RosterExpiryNoticeFailure(registrationId, status, code),
            (sender, attemptId, sent, failures, token) =>
                sender.Send(new RecordRosterExpiryNoticeResultCommand(attemptId, sent, failures), token),
            ct);
}
