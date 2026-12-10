using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.StudentTour;

public static class NarrationTiming
{
    /// <summary>
    /// When the narration of the current visit starts: <paramref name="arrivedAt"/> plus the lead-in, only while the
    /// robot presents the stop (OBSERVING). Null while it drives, before the first arrival, or when the arrival time is
    /// not recorded (an older Tour), in which case each page starts the narration as soon as it sees the arrival.
    /// </summary>
    public static DateTimeOffset? StartsAt(string? step, DateTimeOffset? arrivedAt, NarrationTimingSettings settings) =>
        step == TourRuntime.Observing && arrivedAt is { } at ? at + settings.LeadIn : null;
}
