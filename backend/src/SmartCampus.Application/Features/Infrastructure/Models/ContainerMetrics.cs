namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record ContainerMetrics(
    string Name,
    string State, // "running", "exited", "restarting"
    string Health, // "healthy", "unhealthy", "starting", "none"
    int Restarts,
    long? MemoryUsageBytes);
