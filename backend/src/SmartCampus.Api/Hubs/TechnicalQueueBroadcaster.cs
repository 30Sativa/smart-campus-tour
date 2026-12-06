using System.Threading.Channels;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Api.Hubs;

/// <summary>
/// Sends <c>PoiQueueUpdated</c> after a POI proposal change and <c>RouteQueueUpdated</c> after a route change committed
/// (both without payload) on <c>/hubs/technical</c>, so the Technical Staff lists and bell re-read at once instead of on
/// the next navigation or poll. Coalesced like <see cref="StaffNoticeBroadcaster"/>: at most one send of each event per
/// <see cref="MinimumGap"/>; a lost signal is caught up on reconnect or the next read.
/// </summary>
public sealed class TechnicalQueueBroadcaster(IHubContext<TechnicalStaffHub> hub, ILogger<TechnicalQueueBroadcaster> logger)
    : BackgroundService, IPoiQueueNotifier, IRouteQueueNotifier
{
    public const string PoiEventName = "PoiQueueUpdated";
    public const string RouteEventName = "RouteQueueUpdated";
    public static readonly TimeSpan MinimumGap = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(2);

    // Which events are pending; one wake-up is enough, everything pending at that moment goes in the same round.
    private int poiPending;
    private int routePending;
    private readonly Channel<bool> wake = Channel.CreateBounded<bool>(new BoundedChannelOptions(1)
    {
        FullMode = BoundedChannelFullMode.DropWrite, SingleReader = true,
    });

    public void PoiQueueChanged()
    {
        Interlocked.Exchange(ref poiPending, 1);
        wake.Writer.TryWrite(true);
    }

    public void RouteQueueChanged()
    {
        Interlocked.Exchange(ref routePending, 1);
        wake.Writer.TryWrite(true);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (await wake.Reader.WaitToReadAsync(stoppingToken))
            {
                wake.Reader.TryRead(out _);
                if (Interlocked.Exchange(ref poiPending, 0) == 1) await SendAsync(PoiEventName, stoppingToken);
                if (Interlocked.Exchange(ref routePending, 0) == 1) await SendAsync(RouteEventName, stoppingToken);
                await Task.Delay(MinimumGap, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
    }

    private async Task SendAsync(string eventName, CancellationToken stoppingToken)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            timeout.CancelAfter(SendTimeout);
            await hub.Clients.All.SendAsync(eventName, timeout.Token);
        }
        catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
        {
            logger.LogWarning("Could not publish {Event} ({ExceptionType}).", eventName, exception.GetType().FullName);
        }
    }
}
