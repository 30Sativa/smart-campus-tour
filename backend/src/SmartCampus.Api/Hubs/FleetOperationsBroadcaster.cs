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

public sealed class FleetOperationsBroadcaster(
    IHubContext<FleetOperationsHub> hub,
    IFleetTelemetryStore store,
    FleetSyncSettings settings,
    TimeProvider clock,
    ILogger<FleetOperationsBroadcaster> logger)
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly Channel<byte> telemetryChanges = Channel.CreateBounded<byte>(new BoundedChannelOptions(1)
    {
        FullMode = BoundedChannelFullMode.DropWrite,
        SingleReader = true,
        SingleWriter = false
    });
    private string? lastFreshnessSignature;

    public FleetOperationsRobot[] GetCurrentProjection() => CreateProjection(clock.GetUtcNow());

    public void NotifyTelemetryUpdated() => telemetryChanges.Writer.TryWrite(0);

    public ValueTask<bool> WaitForTelemetryUpdateAsync(CancellationToken cancellationToken) =>
        telemetryChanges.Reader.WaitToReadAsync(cancellationToken);

    public void DrainTelemetryUpdates()
    {
        while (telemetryChanges.Reader.TryRead(out _)) { }
    }

    public Task<bool> PublishCurrentAsync(CancellationToken cancellationToken) =>
        PublishAsync(onlyWhenFreshnessChanges: false, cancellationToken);

    public Task<bool> PublishFreshnessChangesAsync(CancellationToken cancellationToken) =>
        PublishAsync(onlyWhenFreshnessChanges: true, cancellationToken);

    private async Task<bool> PublishAsync(bool onlyWhenFreshnessChanges, CancellationToken cancellationToken)
    {
        await gate.WaitAsync(cancellationToken);
        try
        {
            var now = clock.GetUtcNow();
            var projections = CreateProjection(now);
            var intervalSeconds = settings.FreshnessBroadcastInterval.TotalSeconds;
            var signature = string.Join('|', projections.Select(robot => string.Join(':',
                robot.Id,
                robot.SyncFresh,
                robot.PoseFresh,
                robot.PlannedPathFresh,
                Math.Floor(robot.TelemetryAgeSeconds / intervalSeconds).ToString(CultureInfo.InvariantCulture),
                robot.PoseAgeSeconds is { } poseAge
                    ? Math.Floor(poseAge / intervalSeconds).ToString(CultureInfo.InvariantCulture)
                    : "-")));
            if (onlyWhenFreshnessChanges && string.Equals(signature, lastFreshnessSignature, StringComparison.Ordinal))
                return true;

            try
            {
                using var timeout = new CancellationTokenSource(settings.OperationsBroadcastTimeout);
                using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeout.Token);
                await hub.Clients.All.SendAsync("FleetUpdated", projections, linked.Token);
                lastFreshnessSignature = signature;
                return true;
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                throw;
            }
            catch (OperationCanceledException exception)
            {
                logger.LogWarning("Fleet projection broadcast timed out ({ExceptionType}).", exception.GetType().FullName);
                return false;
            }
            catch (Exception exception)
            {
                logger.LogWarning("Could not publish fleet projection ({ExceptionType}).", exception.GetType().FullName);
                return false;
            }
        }
        finally
        {
            gate.Release();
        }
    }

    private FleetOperationsRobot[] CreateProjection(DateTimeOffset now) => store.GetLatest()
        .Select(snapshot => FleetOperationsProjection.Create(snapshot, now, settings))
        .OrderBy(robot => robot.Id, StringComparer.Ordinal)
        .ToArray();
}
