using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record BackendRuntimeMetrics(
    string FrameworkVersion,
    string Environment,
    double ProcessUptimeSeconds,
    long WorkingSetBytes,
    long GcTotalMemoryBytes,
    int ThreadCount);
