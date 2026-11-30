namespace SmartCampus.Application.Features.Routes;

/// <summary>Rules a new route revision must meet when it is saved (docs/lich-tour-theo-ca.md §2). Saved revisions are not re-checked.</summary>
public sealed class RouteRuleSettings
{
    public const int DefaultMinStops = 2;
    public const decimal DefaultMinStopSeparationMeters = 1.0m;
    public const int MinDwellSeconds = 15;
    public const int MaxDwellSeconds = 300;
    public const int MaxStops = 100;
    /// <summary>ADR-0065: a route whose Viewers vote for the next POI has 3-4 POIs, each with a dwell long enough to vote.</summary>
    public const int MinVoteStops = 3;
    public const int MaxVoteStops = 4;
    public const int MinVoteDwellSeconds = 30;
    /// <summary>
    /// ADR-0076 (FR-29): the reading pace a narration's length is estimated with, in characters per second. The web's
    /// muted subtitles time the browser voice at 12; 10 is slower on purpose, so the estimate errs long, not short.
    /// </summary>
    public const decimal DefaultNarrationCharsPerSecond = 10m;
    public const decimal MaxNarrationCharsPerSecond = 50m;

    public RouteRuleSettings(int? minStops, decimal? minStopSeparationMeters, decimal? narrationCharsPerSecond = null)
    {
        MinStops = minStops ?? DefaultMinStops;
        MinStopSeparationMeters = minStopSeparationMeters ?? DefaultMinStopSeparationMeters;
        NarrationCharsPerSecond = narrationCharsPerSecond ?? DefaultNarrationCharsPerSecond;
        if (MinStops is < 1 or > MaxStops)
            throw new InvalidOperationException($"Routes:MinStops must be between 1 and {MaxStops}.");
        if (MinStopSeparationMeters <= 0)
            throw new InvalidOperationException("Routes:MinStopSeparationMeters must be greater than 0.");
        if (NarrationCharsPerSecond is <= 0 or > MaxNarrationCharsPerSecond)
            throw new InvalidOperationException($"Routes:NarrationCharsPerSecond must be greater than 0 and at most {MaxNarrationCharsPerSecond}.");
    }

    public int MinStops { get; }
    public decimal MinStopSeparationMeters { get; }
    /// <summary>Routes:NarrationCharsPerSecond, <see cref="DefaultNarrationCharsPerSecond"/> when unset.</summary>
    public decimal NarrationCharsPerSecond { get; }

    /// <summary>
    /// The characters a narration is estimated from: the text in Unicode NFC with surrounding white space removed, counted
    /// in UTF-16 units (the same count as a JavaScript string's length, so the web gets the same number). 0 for no text.
    /// </summary>
    public static int NarrationCharacters(string? text) =>
        string.IsNullOrWhiteSpace(text) ? 0 : text.Normalize(System.Text.NormalizationForm.FormC).Trim().Length;

    /// <summary>
    /// ADR-0076: ceil(characters / NarrationCharsPerSecond) seconds; null when there is no text, so a stop without
    /// narration has no estimated length and is never refused for it.
    /// </summary>
    public int? EstimateNarrationSeconds(string? text)
    {
        var characters = NarrationCharacters(text);
        return characters == 0 ? null : (int)Math.Ceiling(characters / NarrationCharsPerSecond);
    }

    /// <summary>Planar X/Y distance on the map, in metres.</summary>
    public static decimal Distance(decimal ax, decimal ay, decimal bx, decimal by)
    {
        var dx = (double)(ax - bx);
        var dy = (double)(ay - by);
        return (decimal)Math.Sqrt(dx * dx + dy * dy);
    }

    public bool TooClose(decimal ax, decimal ay, decimal bx, decimal by) =>
        Distance(ax, ay, bx, by) < MinStopSeparationMeters;
}
