using System.Text;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk;

/// <summary>Limits of Tour talk (ADR-0070). The browser enforces them too.</summary>
public static class TourTalkLimits
{
    public const int MaxTextLength = 500;
    public const int MaxAudioBytes = 1_000_000;
    public const int MaxAudioMilliseconds = 30_000;
    /// <summary>The multipart request may carry a clip and its form fields.</summary>
    public const long MaxStaffRequestBytes = MaxAudioBytes + 64 * 1024;
    public const int ViewerMessagesPerMinute = 6;
    public const int MaxMessagesPerTour = 300;
    /// <summary>Clips beyond the newest ones of a Tour are dropped; their message stays, marked without audio.</summary>
    public const int MaxAudioClipsPerTour = 40;
    /// <summary>A Tour's conversation is forgotten this long after its last message.</summary>
    public static readonly TimeSpan Retention = TimeSpan.FromHours(6);

    /// <summary>The audio formats browsers record (MediaRecorder) and play back.</summary>
    public static readonly IReadOnlySet<string> AudioContentTypes =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac" };

    public static string NormalizeText(string? text) => (text ?? "").Normalize(NormalizationForm.FormC).Trim();

    /// <summary>"audio/webm;codecs=opus" → "audio/webm"; null when not an accepted audio type.</summary>
    public static string? NormalizeAudioType(string? contentType)
    {
        var bare = (contentType ?? "").Split(';', 2)[0].Trim().ToLowerInvariant();
        return AudioContentTypes.Contains(bare) ? bare : null;
    }
}
