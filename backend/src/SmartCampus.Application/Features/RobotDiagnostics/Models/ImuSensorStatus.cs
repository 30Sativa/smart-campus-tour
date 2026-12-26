namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record ImuSensorStatus(
    string Status, // "OK", "WARN", "ERROR", "STALE", "UNKNOWN"
    string? Message,
    bool? YawValid,
    int? FirmwareRearmCount,
    int? FirmwareResetSeenCount,
    int Outages,
    DateTimeOffset? LastValidAt);
