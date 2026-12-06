namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// A POI command whose success changes what the Technical Staff POI lists show: Staff creating, submitting, revising,
/// discarding, retiring or reactivating a proposal, and a Technical Staff import or verification. After it commits,
/// the Technical consoles are told to re-read (<c>PoiQueueUpdated</c> on <c>/hubs/technical</c>).
/// <c>PoiQueueSignalTests</c> holds the list.
/// </summary>
public interface IPoiQueueCommand
{
}

/// <summary>
/// Told after a <see cref="IPoiQueueCommand"/> has committed. A hint only, like <c>TourUpdated</c>: no payload,
/// may be coalesced or lost, and the POI API stays the source of truth.
/// </summary>
public interface IPoiQueueNotifier
{
    void PoiQueueChanged();
}

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told.</summary>
public sealed class NoPoiQueueNotifier : IPoiQueueNotifier
{
    public void PoiQueueChanged() { }
}
