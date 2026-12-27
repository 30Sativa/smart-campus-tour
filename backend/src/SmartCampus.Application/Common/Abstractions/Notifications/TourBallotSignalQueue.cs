namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>
/// Per request: a handler queues the ballot it changed, and <see cref="SmartCampus.Application.Common.Behaviors.TourBallotNotificationBehavior{TRequest, TResponse}"/>
/// hands it on only once the whole request, its commit included, has succeeded. A failed request tells nothing.
/// </summary>
public sealed class TourBallotSignalQueue
{
    private readonly List<TourBallotSignal> pending = [];

    public void Add(TourBallotSignal signal) => pending.Add(signal);

    public IReadOnlyList<TourBallotSignal> Drain()
    {
        var items = pending.ToArray();
        pending.Clear();
        return items;
    }

    public void Clear() => pending.Clear();
}
