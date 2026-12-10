using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// ADR-0072: the relay path that carries one Tour's live guide voice, <c>voice-{tourId:N}</c>. The Operator publishes
/// it over WHIP while the talk channel is open; every invited Viewer of that Tour reads it over WHEP.
/// </summary>
public static class GuideVoicePaths
{
    private const string Prefix = "voice-";

    public static string For(Guid tourId) => Prefix + tourId.ToString("N");

    /// <summary>True only for the exact form <see cref="For"/> makes (lower-case, no dashes).</summary>
    public static bool TryParse(string? path, out Guid tourId)
    {
        tourId = Guid.Empty;
        return path is { Length: 38 } && path.StartsWith(Prefix, StringComparison.Ordinal)
            && Guid.TryParseExact(path[Prefix.Length..], "N", out tourId) && path == For(tourId);
    }
}
