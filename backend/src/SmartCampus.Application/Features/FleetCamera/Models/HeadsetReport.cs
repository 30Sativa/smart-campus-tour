namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>
/// The Quest headset as the robot's quest-stream service reads it over adb (ADR-0056), sent with each camera poll.
/// Values are normalised on arrival; an unknown word becomes <c>unknown</c> instead of failing the poll, so a
/// newer or older NUC never loses camera control over a status field.
/// <see cref="Screen"/> (ADR-0056 addendum) is <c>awake</c>, <c>asleep</c> or <c>unknown</c> (quest-stream could not
/// tell); null means a quest-stream too old to report it, which also cannot run wake/sleep presses.
/// </summary>
public sealed record HeadsetReport(string Connection, int? BatteryPercent, bool? Charging, string? Stream, string? Screen = null);
