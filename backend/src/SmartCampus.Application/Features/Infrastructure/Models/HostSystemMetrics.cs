using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record HostSystemMetrics(
    string MachineName,
    string OsDescription,
    string OsArchitecture,
    int ProcessorCount,
    double? CpuPercent,
    double[]? LoadAverages,
    HostMemoryMetrics? Memory,
    HostDiskMetrics Disk,
    IReadOnlyList<NetworkInterfaceMetrics> Network,
    double? HostUptimeSeconds,
    string Status);
