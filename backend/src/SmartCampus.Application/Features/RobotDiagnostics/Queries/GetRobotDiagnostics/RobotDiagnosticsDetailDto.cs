using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetRobotDiagnostics;

public sealed record RobotDiagnosticsDetailDto(
    string RobotCode,
    string? DisplayName,
    string ConnectionStatus,
    string? AssignedMapKey,
    string? AssignedFrameId,
    string? AssignedAreaName,
    int? AssignedVersionNumber,
    string? LatestDeployedMapKey,
    string? LatestDeployedFrameId,
    bool? LatestDeploymentPassed,
    bool NeedsInspection,
    string? CurrentTourName,
    string? CurrentTourState,
    DateTimeOffset? LastSeenAt,
    bool TelemetryFresh,
    FleetPose? Pose,
    double? BatteryPercent,
    string? OperationalStatus,
    bool? Localized,
    bool? MotionReady,
    string? FaultCode,
    DateTimeOffset? LastDiagnosticsReceivedAt,
    bool DiagnosticsFresh,
    MiniPcResourcesReport? MiniPc,
    Ros2SystemReport? Ros2,
    SensorHealthReport? Sensors,
    bool IsDispatchEnabled,
    FleetRejectedReportView? LastRejectedReport = null,
    string? LastHostId = null,
    string? LastHostname = null,
    DateTimeOffset? HostSeenAt = null,
    Guid? HostMovedToRobotId = null,
    string? HostMovedToRobotCode = null,
    string? HostMovedToRobotDisplayName = null,
    DateTimeOffset? HostMovedAt = null,
    /// <summary>The robot's own Nav2 plan for the goal it is driving to, display only (ADR-0082).</summary>
    FleetPlannedPath? PlannedPath = null,
    double? PlannedPathAgeSeconds = null,
    bool PlannedPathFresh = false);
