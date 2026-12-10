namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// Told after a <see cref="IPoiQueueCommand"/> has committed. A hint only, like <c>TourUpdated</c>: no payload,
/// may be coalesced or lost, and the POI API stays the source of truth.
/// </summary>
public interface IPoiQueueNotifier
{
    void PoiQueueChanged();
}
