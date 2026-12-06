using System.Threading.Channels;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Features.MapPoi;

namespace SmartCampus.Api.Hubs;

/// <summary>
/// Sends <c>PoiQueueUpdated</c> (no payload) on <c>/hubs/technical</c> after a POI proposal change committed, so the
/// Technical Staff POI lists re-read at once instead of on the next navigation. Coalesced like
/// <see cref="StaffNoticeBroadcaster"/>: at most one send per <see cref="MinimumGap"/>; a lost signal is caught up on
/// reconnect or the next read.
/// </summary>
public sealed class PoiQueueBroadcaster(IHubContext<TechnicalStaffHub> hub, ILogger<PoiQueueBroadcaster> logger)
    : BackgroundService, IPoiQueueNotifier
{
    public const string EventName = "PoiQueueUpdated";
    public static readonly TimeSpan MinimumGap = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(2);

    // One pending signal is enough: everything after it is covered by the same send.
    private readonly Channel<bool> pending = Channel.CreateBounded<bool>(new BoundedChannelOptions(1)
    {
        FullMode = BoundedChannelFullMode.DropWrite, SingleReader = true,
    });

    public void PoiQueueChanged() => pending.Writer.TryWrite(true);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (await pending.Reader.WaitToReadAsync(stoppingToken))
            {
                pending.Reader.TryRead(out _);
                try
                {
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                    timeout.CancelAfter(SendTimeout);
                    await hub.Clients.All.SendAsync(EventName, timeout.Token);
                }
                catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                {
                    logger.LogWarning("Could not publish {Event} ({ExceptionType}).", EventName, exception.GetType().FullName);
                }
                await Task.Delay(MinimumGap, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
    }
}
