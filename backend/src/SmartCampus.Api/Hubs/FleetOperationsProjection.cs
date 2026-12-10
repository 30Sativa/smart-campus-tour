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

public static class FleetOperationsProjection
{
    public static FleetOperationsRobot Create(
        FleetTelemetrySnapshot snapshot,
        DateTimeOffset now,
        FleetSyncSettings settings)
    {
        var report = snapshot.Report;
        var syncAge = AgeSeconds(now, snapshot.ReceivedAt);
        var poseAge = report.Pose is null ? (double?)null : AgeSeconds(now, report.Pose.CapturedAt);
        var syncFresh = syncAge <= settings.SyncFreshness.TotalSeconds;
        var poseFresh = poseAge is { } age && age <= settings.PoseFreshness.TotalSeconds;
        // ADR-0082: the planned path is held to the pose freshness window; Nav2 replans about once a second while driving.
        var path = snapshot.PlannedPath;
        var pathAge = path is null ? (double?)null : AgeSeconds(now, path.CapturedAt);
        var pathFresh = pathAge is { } plannedAge && plannedAge <= settings.PoseFreshness.TotalSeconds;
        return new FleetOperationsRobot(
            snapshot.Robot.RobotCode,
            string.IsNullOrWhiteSpace(snapshot.Robot.DisplayName) ? snapshot.Robot.RobotCode : snapshot.Robot.DisplayName,
            "Unknown",
            syncFresh ? "Live" : "Stale",
            report.BatteryPercent,
            snapshot.ReceivedAt,
            syncAge,
            "Unknown",
            SourceName(snapshot.Robot.SourceType),
            report.Status switch { "IDLE" => "Idle", "NAVIGATING" => "Navigating", _ => "Unknown" },
            report.Pose,
            poseAge,
            report.Localized,
            report.MotionReady,
            syncFresh,
            poseFresh,
            report.Status,
            report.StreamId,
            report.Seq,
            report.ReportedAt,
            report.MapKey,
            report.FrameId,
            report.LegId,
            report.FaultCode,
            snapshot.Robot.NeedsInspection,
            null,
            path,
            pathAge,
            pathFresh);
    }

    private static double AgeSeconds(DateTimeOffset now, DateTimeOffset time) =>
        Math.Max(0, (now - time).TotalSeconds);

    private static string SourceName(string sourceType) => sourceType switch
    {
        "PHYSICAL" => "Physical",
        "GAZEBO" => "Gazebo",
        "EMULATOR" => "Emulator",
        _ => "Unknown"
    };
}
