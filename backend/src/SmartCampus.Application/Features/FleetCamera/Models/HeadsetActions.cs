namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>The two buttons of the ADR-0056 addendum: wake the headset's display, or put it to sleep.</summary>
public static class HeadsetActions
{
    public const string Wake = "WAKE";
    public const string Sleep = "SLEEP";

    public static bool IsKnown(string? action) => action is Wake or Sleep;
}
