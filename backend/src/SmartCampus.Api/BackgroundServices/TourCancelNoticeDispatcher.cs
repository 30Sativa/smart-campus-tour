using SmartCampus.Application.Features.Tours.Commands.DeliverCancelNotice;

namespace SmartCampus.Api.BackgroundServices;

/// <summary>Sends committed cancellation notices: claim, send outside SQL, record in a fresh scope.</summary>
public sealed class TourCancelNoticeDispatcher(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<TourCancelNoticeDispatcher> logger)
{
    public Task DispatchPendingAsync(CancellationToken ct) =>
        NoticeBatchDispatcher.DispatchPendingAsync(
            scopes,
            clock,
            logger,
            "Tour cancel notice",
            (repo, staleBefore, token) => repo.PendingTourCancelNoticesAsync(staleBefore, token),
            (sender, work, token) => sender.Send(new ClaimTourCancelNoticeCommand(work.AttemptId, work.Interrupted), token),
            (emailSender, email, token) => emailSender.SendTourCancelledAsync(email, token),
            email => email.RegistrationId,
            (registrationId, status, code) => new TourCancelNoticeFailure(registrationId, status, code),
            (sender, attemptId, sent, failures, token) =>
                sender.Send(new RecordTourCancelNoticeResultCommand(attemptId, sent, failures), token),
            ct);
}
