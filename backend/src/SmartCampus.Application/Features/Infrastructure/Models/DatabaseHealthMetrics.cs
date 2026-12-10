using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record DatabaseHealthMetrics(
    string Status, // "ONLINE", "DEGRADED", "UNAVAILABLE"
    bool CanConnect,
    double? LatencyMs,
    string Provider,
    string? Error);
