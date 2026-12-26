using MediatR;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Queries.ListDueRobotCommands;
using SmartCampus.Application.Features.Mapping.Commands.SweepMappingSession;
using SmartCampus.Application.Features.Mapping.Queries.ListDueMappingSessions;

namespace SmartCampus.Api.BackgroundServices;

/// <summary>
/// Applies command timeout rules on a timer, whatever <c>FleetCommands:Enabled</c> says. Each transition is its own
/// transaction and isolated so one failure does not abort the rest of the tick.
/// </summary>
public sealed class FleetCommandSweeper(
    IServiceScopeFactory scopes,
    FleetCommandSettings settings,
    ILogger<FleetCommandSweeper> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(settings.SweepInterval);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await SweepAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception)
            {
                logger.LogWarning("Fleet command sweep failed ({ExceptionType}).", exception.GetType().FullName);
            }
        }
    }

    private async Task SweepAsync(CancellationToken ct)
    {
        IReadOnlyList<Guid> due;
        await using (var scope = scopes.CreateAsyncScope())
            due = await scope.ServiceProvider.GetRequiredService<ISender>().Send(new ListDueRobotCommandsQuery(), ct);
        foreach (var command in due)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<ISender>().Send(new SweepRobotCommandCommand(command), ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception exception)
            {
                logger.LogWarning("Fleet command sweep for {CommandId} failed ({ExceptionType}).", command, exception.GetType().FullName);
            }
        }

        // ADR-0092 decision 12: mapping sessions whose robot went silent (ROBOT_LOST) or whose package never came.
        IReadOnlyList<Guid> dueSessions;
        await using (var scope = scopes.CreateAsyncScope())
            dueSessions = await scope.ServiceProvider.GetRequiredService<ISender>().Send(new ListDueMappingSessionsQuery(), ct);
        foreach (var session in dueSessions)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<ISender>().Send(new SweepMappingSessionCommand(session), ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception exception)
            {
                logger.LogWarning("Mapping session sweep for {SessionId} failed ({ExceptionType}).", session, exception.GetType().FullName);
            }
        }
    }
}
