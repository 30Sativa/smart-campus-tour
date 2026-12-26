namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>What Staff see about a robot's headset. <see cref="Stale"/>: the last report is older than the listening window.</summary>
public sealed record RobotHeadsetStatus(
    string RobotCode,
    bool Reported,
    string? Connection,
    int? BatteryPercent,
    bool? Charging,
    string? Stream,
    DateTimeOffset? ReportedAt,
    bool Stale,
    string? Screen = null);
