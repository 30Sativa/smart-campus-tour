using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Claims;
using System.Threading.Channels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Api.Hubs;

public sealed class FleetFreshnessMonitor(
    FleetOperationsBroadcaster broadcaster,
    FleetSyncSettings settings,
    ILogger<FleetFreshnessMonitor> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(settings.FreshnessBroadcastInterval);
        var telemetryUpdate = broadcaster.WaitForTelemetryUpdateAsync(stoppingToken).AsTask();
        var freshnessTick = timer.WaitForNextTickAsync(stoppingToken).AsTask();

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var completed = await Task.WhenAny(telemetryUpdate, freshnessTick);
                if (completed == telemetryUpdate)
                {
                    if (!await telemetryUpdate)
                        return;

                    broadcaster.DrainTelemetryUpdates();
                    telemetryUpdate = broadcaster.WaitForTelemetryUpdateAsync(stoppingToken).AsTask();
                    if (!await broadcaster.PublishCurrentAsync(stoppingToken))
                    {
                        await Task.Delay(settings.OperationsBroadcastRetryDelay, stoppingToken);
                        broadcaster.NotifyTelemetryUpdated();
                    }
                }
                else
                {
                    if (!await freshnessTick)
                        return;

                    freshnessTick = timer.WaitForNextTickAsync(stoppingToken).AsTask();
                    await broadcaster.PublishFreshnessChangesAsync(stoppingToken);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception)
            {
                logger.LogWarning("Fleet freshness monitor failed ({ExceptionType}).", exception.GetType().FullName);
            }
        }
    }
}
