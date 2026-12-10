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
