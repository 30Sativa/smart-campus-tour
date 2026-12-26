namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>The headset as quest-stream read it; every field is optional and normalised by the backend.</summary>
public sealed record FleetHeadsetReport(string? Connection, int? BatteryPercent, bool? Charging, string? Stream,
    string? Screen = null);
