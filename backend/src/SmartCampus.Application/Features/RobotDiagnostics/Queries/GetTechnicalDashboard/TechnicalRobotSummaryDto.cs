using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Common.Models;
using System.Globalization;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed record TechnicalRobotSummaryDto(
    Guid Id,
    string RobotCode,
    string? DisplayName,
    string ConnectionStatus,
    bool SyncFresh,
    DateTimeOffset? LastSeenAt,
    double? BatteryPercent,
    string? AssignedMapKey,
    string? AssignedFrameId,
    string? LatestDeployedMapKey,
    string? LatestDeployedFrameId,
    bool? LatestDeploymentPassed,
    bool ContextMismatch,
    bool? Localized,
    bool? MotionReady,
    bool NeedsInspection,
    Guid? CurrentTourId,
    string? CurrentTourName,
    string? CurrentTourState,
    string RowVersion,
    int ConfigVersion,
    bool HasDiagnostics,
    bool DiagnosticsFresh,
    double? CpuPercent,
    double? CpuTemperatureCelsius,
    string? LidarStatus,
    string? ImuStatus,
    bool IsDispatchEnabled,
    FleetRejectedReportView? LastRejectedReport = null,
    string? LastHostId = null,
    string? LastHostname = null,
    DateTimeOffset? HostSeenAt = null,
    Guid? HostMovedToRobotId = null,
    string? HostMovedToRobotCode = null,
    string? HostMovedToRobotDisplayName = null,
    DateTimeOffset? HostMovedAt = null);
