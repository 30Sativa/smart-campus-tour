using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>ADR-0075: the video switch events of one Tour; the newest one is the Tour's video mode.</summary>
internal static class TourVideoModeReads
{
    public static IQueryable<TourEvent> Switches(ApplicationDbContext db, Guid tourId) =>
        db.TourEvents.Where(e => e.TourId == tourId &&
            (e.EventType == TourLifecycleEvents.VideoFallbackStarted || e.EventType == TourLifecycleEvents.VideoLiveRestored));

    /// <summary>
    /// The switches and the Operator's POI choices for the fallback video (ADR-0075 stage 2): a choice counts while it is
    /// the newest of these.
    /// </summary>
    public static IQueryable<TourEvent> SwitchesAndSelections(ApplicationDbContext db, Guid tourId) =>
        db.TourEvents.Where(e => e.TourId == tourId &&
            (e.EventType == TourLifecycleEvents.VideoFallbackStarted || e.EventType == TourLifecycleEvents.VideoLiveRestored ||
                e.EventType == TourLifecycleEvents.FallbackVideoPoiSelected));
}
