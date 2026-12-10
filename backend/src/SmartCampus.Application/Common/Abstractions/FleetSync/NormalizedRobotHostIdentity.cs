namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>
/// Gently normalized MiniPC host identity reported by a robot on Fleet Sync or Diagnostics.
/// Overly long, whitespace-only, or control-character values are ignored safely so older or
/// misconfigured clients never fail telemetry/diagnostics ingestion.
/// </summary>
public sealed record NormalizedRobotHostIdentity(string? HostId, string? Hostname)
{
    public const int MaxHostIdLength = 32;
    public const int MaxHostnameLength = 128;

    public bool HasAny => HostId is not null || Hostname is not null;

    public static NormalizedRobotHostIdentity Normalize(string? rawHostId, string? rawHostname) =>
        new(NormalizeHostId(rawHostId), NormalizeHostname(rawHostname));

    public static string? NormalizeHostId(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim().ToLowerInvariant();
        if (trimmed.Length == 0 || trimmed.Length > MaxHostIdLength || HasControlChars(trimmed))
            return null;
        return trimmed;
    }

    public static string? NormalizeHostname(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        if (trimmed.Length == 0 || trimmed.Length > MaxHostnameLength || HasControlChars(trimmed))
            return null;
        return trimmed;
    }

    private static bool HasControlChars(string value)
    {
        foreach (var ch in value)
        {
            if (char.IsControl(ch)) return true;
        }
        return false;
    }
}
