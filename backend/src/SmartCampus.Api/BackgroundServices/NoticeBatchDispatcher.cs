using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations.Models;

namespace SmartCampus.Api.BackgroundServices;

/// <summary>
/// Shared outbox-style notice batch delivery loop: claim inside SQL, send outside SQL, record outcome in a fresh scope.
/// </summary>
internal static class NoticeBatchDispatcher
{
    private static readonly TimeSpan ClaimStaleAfter = TimeSpan.FromMinutes(2);
    private static readonly TimeSpan PauseBetweenSends = TimeSpan.FromMilliseconds(600);

    public static async Task DispatchPendingAsync<TEmail, TFailure>(
        IServiceScopeFactory scopes,
        TimeProvider clock,
        ILogger logger,
        string noticeKind,
        Func<IInvitationRepository, DateTimeOffset, CancellationToken, Task<IReadOnlyList<EmailWorkItem>>> listPending,
        Func<ISender, EmailWorkItem, CancellationToken, Task<IReadOnlyList<TEmail>>> claim,
        Func<IInvitationEmailSender, TEmail, CancellationToken, Task<EmailSendResult>> send,
        Func<TEmail, Guid> getRegistrationId,
        Func<Guid, string, string, TFailure> createFailure,
        Func<ISender, Guid, int, IReadOnlyList<TFailure>, CancellationToken, Task> recordResult,
        CancellationToken ct)
    {
        await using var scan = scopes.CreateAsyncScope();
        var pending = await listPending(
            scan.ServiceProvider.GetRequiredService<IInvitationRepository>(),
            clock.GetUtcNow() - ClaimStaleAfter,
            ct);

        foreach (var work in pending)
        {
            await using var scope = scopes.CreateAsyncScope();
            var emails = await claim(scope.ServiceProvider.GetRequiredService<ISender>(), work, ct);
            if (emails.Count == 0) continue;

            var emailSender = scope.ServiceProvider.GetRequiredService<IInvitationEmailSender>();
            var sent = 0;
            var failures = new List<TFailure>();
            foreach (var email in emails)
            {
                EmailSendResult result;
                try { result = await send(emailSender, email, ct); }
                catch (Exception) { result = new("UNKNOWN", "DELIVERY_UNCERTAIN"); }

                if (result.Status == "ACCEPTED")
                {
                    sent++;
                }
                else
                {
                    var registrationId = getRegistrationId(email);
                    failures.Add(createFailure(registrationId, result.Status, result.Code));
                    logger.LogWarning("{NoticeKind} {AttemptId} for registration {RegistrationId} recorded {Status} ({Code}).",
                        noticeKind, work.AttemptId, registrationId, result.Status, result.Code);
                }

                await Task.Delay(PauseBetweenSends, ct);
            }

            await using var recording = scopes.CreateAsyncScope();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            await recordResult(recording.ServiceProvider.GetRequiredService<ISender>(), work.AttemptId, sent, failures, timeout.Token);
        }
    }
}
