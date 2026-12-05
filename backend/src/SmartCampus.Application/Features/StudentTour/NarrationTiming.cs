using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// The <c>Narration</c> section: how long after the robot arrives at a stop its narration starts. The headset MC uses
/// this time to step out and greet; the Student page and the headset both start the narration at the same moment, so
/// the voice on the page and the MC's subtitles in the video stay together (docs/architecture.md, narration clock).
/// </summary>
public sealed class NarrationTimingSettings
{
    public NarrationTimingSettings(int? leadInSeconds = null)
    {
        var seconds = leadInSeconds ?? 6;
        if (seconds is < 0 or > 30)
            throw new InvalidOperationException("Narration:LeadInSeconds must be between 0 and 30.");
        LeadIn = TimeSpan.FromSeconds(seconds);
    }

    public TimeSpan LeadIn { get; }
}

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
