namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>
/// What a Staff page learns when it renews its lease. <see cref="Stream"/> is the relay URL and token (ADR-0055), null
/// when the relay is not configured or carries another robot.
/// </summary>
public sealed record RobotCameraStatus(
    string RobotCode,
    bool Wanted,
    string Reason,
    bool RobotListening,
    DateTimeOffset? LastPollAt,
    DateTimeOffset? LeaseUntil,
    StreamRelay.StreamAccess? Stream = null);
