using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Api.Hubs;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;

namespace SmartCampus.Api.Controllers;

public sealed record FleetSyncRequest(
    string RobotId,
    Guid StreamId,
    long Seq,
    DateTimeOffset ReportedAt,
    string MapKey,
    string FrameId,
    FleetPoseRequest? Pose,
    string Status,
    Guid? LegId,
    bool? Localized,
    bool? MotionReady,
    string? FaultCode,
    double? BatteryPercent,
    FleetPlannedPathRequest? PlannedPath = null,
    string? HostId = null,
    string? Hostname = null,
    bool? NavActive = null,
    string? BridgeCommit = null,
    int? BridgeBuild = null,
    FleetSavedPoseRequest? LastSavedPose = null)
{
    public FleetTelemetryReport ToReport() => new(
        RobotId, StreamId, Seq, ReportedAt, MapKey, FrameId,
        Pose is null ? null : new FleetPose(Pose.X, Pose.Y, Pose.Yaw, Pose.CapturedAt),
        Status, LegId, Localized, MotionReady, FaultCode, BatteryPercent,
        PlannedPath is null ? null : new FleetPlannedPath(PlannedPath.CapturedAt,
            PlannedPath.Points?.Select(point => new FleetPathPoint(point.X, point.Y)).ToArray() ?? []),
        HostId, Hostname, NavActive, BridgeCommit, BridgeBuild,
        LastSavedPose is null ? null : new FleetSavedPose(LastSavedPose.X, LastSavedPose.Y, LastSavedPose.YawDeg,
            LastSavedPose.MapVersionId, LastSavedPose.SavedAt));
}
