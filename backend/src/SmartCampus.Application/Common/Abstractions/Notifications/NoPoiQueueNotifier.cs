namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told.</summary>
public sealed class NoPoiQueueNotifier : IPoiQueueNotifier
{
    public void PoiQueueChanged() { }
}
