namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record DatabaseHealthMetrics(
    string Status, // "ONLINE", "DEGRADED", "UNAVAILABLE"
    bool CanConnect,
    double? LatencyMs,
    string Provider,
    string? Error);
