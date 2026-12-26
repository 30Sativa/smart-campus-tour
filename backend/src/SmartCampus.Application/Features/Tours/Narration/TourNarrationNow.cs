using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Narration;

public static class TourNarrationNow
{
    /// <summary>
    /// The current stop's narration while a RUNNING Tour presents it (OBSERVING); null in every other step, and when
    /// the stop has no file to play (no POI file and no server voice: Students hear the browser voice, which a recording
    /// cannot take).
    /// </summary>
    public static TourNarrationNowView? For(StudentTourViewData? data, bool speechEnabled, NarrationTimingSettings timing,
        DateTimeOffset now)
    {
        if (data is not { State: TourRuntime.Running, CurrentStep: TourRuntime.Observing, CurrentPoiId: { } poiId }) return null;
        if (data.Stops.FirstOrDefault(stop => stop.PoiId == poiId) is not { } stop) return null;
        var url = GetStudentTourViewQueryHandler.SafeAudioUrl(stop.AudioUrl)
            ?? GetStudentTourViewQueryHandler.SpokenNarrationUrl(stop, speechEnabled);
        return url is null ? null
            : new TourNarrationNowView(poiId, url, NarrationTiming.StartsAt(data.CurrentStep, data.ArrivedAt, timing), now);
    }
}
