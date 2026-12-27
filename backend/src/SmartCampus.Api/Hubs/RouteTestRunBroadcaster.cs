using System.Threading.Channels;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Api.Hubs;

/// <summary>
/// ADR-0098: <c>RouteTestRunUpdated</c> (runId, routeRevisionId, status) on <c>/hubs/technical</c>, the same way
/// <see cref="TechnicalNavAndPoiCheckBroadcaster"/> sends <c>PoiCheckRunUpdated</c>: a bounded queue drained by one sender so
/// a command never waits on SignalR.
/// </summary>
public sealed class RouteTestRunBroadcaster(IHubContext<TechnicalStaffHub> hub, ILogger<RouteTestRunBroadcaster> logger)
    : BackgroundService, IRouteTestRunNotifier
{
    public const string RouteTestRunEventName = "RouteTestRunUpdated";
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(2);

    private readonly Channel<object> events = Channel.CreateBounded<object>(
        new BoundedChannelOptions(256) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

    public void RouteTestRunUpdated(Guid runId, Guid routeRevisionId, string status) =>
        events.Writer.TryWrite(new { runId, routeRevisionId, status });

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await foreach (var payload in events.Reader.ReadAllAsync(stoppingToken))
                await SendAsync(payload, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
    }

    private async Task SendAsync(object payload, CancellationToken stoppingToken)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            timeout.CancelAfter(SendTimeout);
            await hub.Clients.All.SendAsync(RouteTestRunEventName, payload, timeout.Token);
        }
        catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
        {
            logger.LogWarning("Could not publish {Event} ({ExceptionType}).", RouteTestRunEventName, exception.GetType().FullName);
        }
    }
}
