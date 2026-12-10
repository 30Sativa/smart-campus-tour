using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Claims;
using System.Threading.Channels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Api.Hubs;

public sealed record FleetOperationsRobot(
    string Id,
    string Name,
    string OperationalState,
    string ConnectionState,
    double? BatteryPercent,
    DateTimeOffset LastSeenAt,
    double TelemetryAgeSeconds,
    string SensorHealth,
    string Source,
    string ExecutionState,
    FleetPose? Pose,
    double? PoseAgeSeconds,
    bool? Localized,
    bool? MotionReady,
    bool SyncFresh,
    bool PoseFresh,
    string ExecutionStatus,
    Guid StreamId,
    long Seq,
    DateTimeOffset ReportedAt,
    string MapKey,
    string FrameId,
    Guid? LegId,
    string? FaultCode,
    bool NeedsCheck,
    bool? Assignable,
    FleetPlannedPath? PlannedPath = null,
    double? PlannedPathAgeSeconds = null,
    bool PlannedPathFresh = false);
