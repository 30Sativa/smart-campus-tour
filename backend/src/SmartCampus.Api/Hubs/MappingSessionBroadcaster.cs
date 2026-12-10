using System.Collections.Concurrent;
using System.Threading.Channels;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Common.Abstractions.Mapping;

namespace SmartCampus.Api.Hubs;

/// <summary>
/// ADR-0092 on <c>/hubs/technical</c>: <c>MappingPreview {sessionId, capturedAt}</c> (coalesced, at most one per session per
/// <see cref="MinimumGap"/>; the page then reads GET .../preview), <c>MappingSessionUpdated {sessionId, state}</c> and
/// <c>MappingCompleted {sessionId, mapVersionId}</c>. Sent after the commit; a lost event is caught up by the page's poll.
/// </summary>
public sealed class MappingSessionBroadcaster(IHubContext<TechnicalStaffHub> hub, ILogger<MappingSessionBroadcaster> logger)
    : BackgroundService, IMappingSessionNotifier
{
    public const string PreviewEventName = "MappingPreview";
    public const string SessionEventName = "MappingSessionUpdated";
    public const string CompletedEventName = "MappingCompleted";
    public static readonly TimeSpan MinimumGap = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(2);

    private readonly ConcurrentDictionary<Guid, DateTimeOffset> previews = new();
    private readonly Channel<(string Event, object Payload)> events = Channel.CreateBounded<(string, object)>(
        new BoundedChannelOptions(256) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

    public void PreviewUpdated(Guid sessionId, DateTimeOffset capturedAt) => previews[sessionId] = capturedAt;

    public void SessionUpdated(Guid sessionId, string state) =>
        events.Writer.TryWrite((SessionEventName, new { sessionId, state }));

    public void Completed(Guid sessionId, Guid mapVersionId) =>
        events.Writer.TryWrite((CompletedEventName, new { sessionId, mapVersionId }));

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            using var timer = new PeriodicTimer(MinimumGap);
            var sendEvents = Task.Run(() => SendEventsAsync(stoppingToken), stoppingToken);
            while (await timer.WaitForNextTickAsync(stoppingToken))
                foreach (var sessionId in previews.Keys)
                    if (previews.TryRemove(sessionId, out var capturedAt))
                        await SendAsync(PreviewEventName, new { sessionId, capturedAt }, stoppingToken);
            await sendEvents;
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
    }

    private async Task SendEventsAsync(CancellationToken stoppingToken)
    {
        await foreach (var (eventName, payload) in events.Reader.ReadAllAsync(stoppingToken))
            await SendAsync(eventName, payload, stoppingToken);
    }

    private async Task SendAsync(string eventName, object payload, CancellationToken stoppingToken)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            timeout.CancelAfter(SendTimeout);
            await hub.Clients.All.SendAsync(eventName, payload, timeout.Token);
        }
        catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
        {
            logger.LogWarning("Could not publish {Event} ({ExceptionType}).", eventName, exception.GetType().FullName);
        }
    }
}
