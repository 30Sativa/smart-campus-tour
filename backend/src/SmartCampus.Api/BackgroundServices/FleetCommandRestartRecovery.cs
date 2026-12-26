using MediatR;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Tours.Commands.RecoverTourAfterRestart;
using SmartCampus.Application.Features.Tours.Queries.ListRunningTours;

namespace SmartCampus.Api.BackgroundServices;

/// <summary>
/// Runs once before the host accepts requests (hosted services start before the server), whatever
/// <c>FleetCommands:Enabled</c> says: a Tour started before the flag was turned off still needs its Operator.
/// </summary>
public sealed class FleetCommandRestartRecovery(
    IServiceScopeFactory scopes,
    FleetCommandSettings settings,
    ILogger<FleetCommandRestartRecovery> logger) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        try
        {
            await RecoverAsync(cancellationToken);
        }
        catch (Exception exception) when (!settings.Enabled && exception is not OperationCanceledException)
        {
            logger.LogWarning("Fleet command restart recovery failed while commands are off ({ExceptionType}); no GoTo can be delivered.",
                exception.GetType().FullName);
        }
    }

    private async Task RecoverAsync(CancellationToken cancellationToken)
    {
        IReadOnlyList<Guid> tours;
        await using (var scope = scopes.CreateAsyncScope())
            tours = await scope.ServiceProvider.GetRequiredService<ISender>().Send(new ListRunningToursQuery(), cancellationToken);
        foreach (var tour in tours)
        {
            await using var scope = scopes.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<ISender>().Send(new RecoverTourAfterRestartCommand(tour), cancellationToken);
        }
        if (tours.Count > 0) logger.LogWarning("Backend restart interrupted {TourCount} running Tours; each now needs its Operator.", tours.Count);
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
