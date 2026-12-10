using System.Threading.Channels;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Common.Abstractions.MapPoi;

namespace SmartCampus.Api.Hubs;

public sealed class TechnicalNavAndPoiCheckBroadcaster(IHubContext<TechnicalStaffHub> hub, ILogger<TechnicalNavAndPoiCheckBroadcaster> logger)
    : BackgroundService, ITechnicalNavAndPoiCheckNotifier
{
    public const string RobotNavEventName = "RobotNavUpdated";
    public const string PoiCheckRunEventName = "PoiCheckRunUpdated";
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(2);

    private readonly Channel<(string Event, object Payload)> events = Channel.CreateBounded<(string, object)>(
        new BoundedChannelOptions(256) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

    public void RobotNavUpdated(Guid robotId, bool navActive, string? openNavCommandKind) =>
        events.Writer.TryWrite((RobotNavEventName, new { robotId, navActive, openNavCommandKind }));

    public void PoiCheckRunUpdated(Guid runId, Guid poiRevisionId, Guid proposalId, string status, string? result) =>
        events.Writer.TryWrite((PoiCheckRunEventName, new { runId, poiRevisionId, proposalId, status, result }));

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await foreach (var (eventName, payload) in events.Reader.ReadAllAsync(stoppingToken))
                await SendAsync(eventName, payload, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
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
