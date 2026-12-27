namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record BackendRuntimeMetrics(
    string FrameworkVersion,
    string Environment,
    double ProcessUptimeSeconds,
    long WorkingSetBytes,
    long GcTotalMemoryBytes,
    int ThreadCount);
