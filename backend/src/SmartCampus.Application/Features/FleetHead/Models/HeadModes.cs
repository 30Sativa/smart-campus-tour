namespace SmartCampus.Application.Features.FleetHead.Models;

/// <summary>
/// Per-Tour head mode: AUTO does what each POI's camera preset says at arrival and turns to the front when the Tour
/// leaves; MANUAL only follows the Operator's buttons (a quick switch-off of the POI presets).
/// </summary>
public static class HeadModes
{
    public const string Manual = "MANUAL";
    public const string Auto = "AUTO";

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal) { Manual, Auto };
}
