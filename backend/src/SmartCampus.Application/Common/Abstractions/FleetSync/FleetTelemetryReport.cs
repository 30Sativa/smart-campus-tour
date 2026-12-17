namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record FleetTelemetryReport(
    string RobotId,
    Guid StreamId,
    long Seq,
    DateTimeOffset ReportedAt,
    string MapKey,
    string FrameId,
    FleetPose? Pose,
    string Status,
    Guid? LegId,
    bool? Localized,
    bool? MotionReady,
    string? FaultCode,
    double? BatteryPercent,
    FleetPlannedPath? PlannedPath = null,
    string? HostId = null,
    string? Hostname = null,
    bool? NavActive = null,
    // ADR-0096: the fleet_bridge runtime's short commit and its build (commits since robot-baseline-20261102).
    string? BridgeCommit = null,
    int? BridgeBuild = null,
    // ADR-0100 update: the pose saved before the last power-off, only for the map version the robot has loaded.
    FleetSavedPose? LastSavedPose = null);
