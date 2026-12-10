using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record HostMemoryMetrics(
    long TotalBytes,
    long AvailableBytes,
    long UsedBytes,
    double UsedPercent,
    long? SwapTotalBytes,
    long? SwapUsedBytes,
    double? SwapUsedPercent);
