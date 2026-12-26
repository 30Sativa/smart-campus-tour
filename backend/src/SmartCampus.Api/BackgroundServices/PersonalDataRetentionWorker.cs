using MediatR;
using SmartCampus.Application.Features.PersonalDataRetention.Commands.ErasePersonalData;
using SmartCampus.Application.Features.PersonalDataRetention.Queries.ListToursDueForPersonalDataErasure;

namespace SmartCampus.Api.BackgroundServices;

/// <summary>
/// ADR-0077 (FR-40d / NS-07): every hour, erases the viewer personal data of Tours that ended more than
/// Tours:PersonalDataRetentionDays (30 by default) ago. Each Tour is its own command and transaction; a failed Tour is
/// retried next run, and an erased one is never touched again.
/// </summary>
public sealed class PersonalDataRetentionWorker(IServiceScopeFactory scopes, TimeProvider clock, ILogger<PersonalDataRetentionWorker> logger)
    : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval, clock);
        do
        {
            try { await RunOnceAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception error) { logger.LogWarning("Personal data retention run failed ({ErrorType}).", error.GetType().Name); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task RunOnceAsync(CancellationToken ct)
    {
        IReadOnlyList<Guid> due;
        await using (var scope = scopes.CreateAsyncScope())
            due = await scope.ServiceProvider.GetRequiredService<ISender>().Send(new ListToursDueForPersonalDataErasureQuery(), ct);
        var rows = 0;
        foreach (var tourId in due)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                rows += await scope.ServiceProvider.GetRequiredService<ISender>().Send(new ErasePersonalDataCommand(tourId), ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception error) { logger.LogWarning("Personal data erasure of Tour {TourId} failed ({ErrorType}); it is retried next run.", tourId, error.GetType().Name); }
        }
        if (rows > 0) logger.LogInformation("Personal data retention erased {Rows} roster rows of {Tours} Tours.", rows, due.Count);
    }
}
