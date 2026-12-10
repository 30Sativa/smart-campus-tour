namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>A report Fleet Sync refused because its map/frame is not the robot's assigned map; <c>At</c> is when it arrived.</summary>
public sealed record FleetRejectedReport(string MapKey, string FrameId, DateTimeOffset At);
