using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>
/// Told after a <see cref="IRouteQueueCommand"/> has committed. A hint only, like <c>PoiQueueUpdated</c>: no payload,
/// may be coalesced or lost, and the route API stays the source of truth.
/// </summary>
public interface IRouteQueueNotifier
{
    void RouteQueueChanged();
}
