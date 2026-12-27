namespace SmartCampus.Application.Features.FleetCamera.Models;

public static class HeadsetReports
{
    private static readonly string[] Connections = { "connected", "unauthorized", "offline", "not_found", "adb_error", "unknown" };
    private static readonly string[] Streams = { "live", "connecting", "paused", "lost" };
    private static readonly string[] Screens = { "awake", "asleep", "unknown" };

    /// <summary>
    /// Lower-cased known words, battery clamped to 0..100; a missing or unknown connection is <c>unknown</c>, an unknown
    /// stream is null, a missing screen stays null and an unknown word for it becomes <c>unknown</c>.
    /// </summary>
    public static HeadsetReport Normalise(string? connection, int? batteryPercent, bool? charging, string? stream,
        string? screen = null)
    {
        string c = (connection ?? "").Trim().ToLowerInvariant();
        string s = (stream ?? "").Trim().ToLowerInvariant();
        string sc = (screen ?? "").Trim().ToLowerInvariant();
        return new HeadsetReport(
            Array.IndexOf(Connections, c) >= 0 ? c : "unknown",
            batteryPercent is { } level ? Math.Clamp(level, 0, 100) : null,
            charging,
            Array.IndexOf(Streams, s) >= 0 ? s : null,
            screen is null ? null : Array.IndexOf(Screens, sc) >= 0 ? sc : "unknown");
    }
}
