using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;

/// <summary>Optional payload reported by the robot on LoadMap ARRIVED (ADR-0090).</summary>
/// <summary>NavRunning: nav runs after the load (restarted) or was left off; robots before it sent the same value as NavUp.</summary>
public sealed record MapLoadResultPayload(Guid? MapVersionId, string? PackageSha256, string? MapKey, string? FrameId, bool? NavRunning,
    bool? NavActive = null, string? LogTail = null);

public sealed record CommandArrivedPose(double X, double Y, double YawDeg, string? FrameId = null, Guid? MapVersionId = null);
