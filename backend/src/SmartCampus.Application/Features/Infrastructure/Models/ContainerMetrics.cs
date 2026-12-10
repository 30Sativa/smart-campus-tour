using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record ContainerMetrics(
    string Name,
    string State, // "running", "exited", "restarting"
    string Health, // "healthy", "unhealthy", "starting", "none"
    int Restarts,
    long? MemoryUsageBytes);
