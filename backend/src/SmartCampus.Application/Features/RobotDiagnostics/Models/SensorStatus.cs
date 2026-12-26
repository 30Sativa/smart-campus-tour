namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record SensorStatus(
    string Status, // "OK", "WARN", "ERROR", "STALE", "UNKNOWN", "NOT_EQUIPPED"
    string? Message,
    double? RateHz,
    DateTimeOffset? LastValidAt);
