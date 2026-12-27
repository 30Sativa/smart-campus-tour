namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record HostMemoryMetrics(
    long TotalBytes,
    long AvailableBytes,
    long UsedBytes,
    double UsedPercent,
    long? SwapTotalBytes,
    long? SwapUsedBytes,
    double? SwapUsedPercent);
