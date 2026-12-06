using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// ADR-0080 amendment: the narration Viewers hear at the current stop, for the Operator's recorder to mix into the
/// fallback recording. <see cref="AudioUrl"/> is the same file the Student page plays (the POI's own file, or the
/// server voice's <c>/api/narration-audio/...</c>, ADR-0081). <see cref="StartsAt"/> is the narration clock's start
/// (docs/architecture.md), null when the arrival time is unknown; <see cref="ServerTime"/> lets the page place it on its
/// own clock.
/// </summary>
public sealed record TourNarrationNowView(Guid PoiId, string AudioUrl, DateTimeOffset? StartsAt, DateTimeOffset ServerTime);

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
