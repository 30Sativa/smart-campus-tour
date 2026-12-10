using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record HostDiskMetrics(
    string MountPoint,
    string DriveFormat,
    long TotalBytes,
    long AvailableFreeBytes,
    long UsedBytes,
    double UsedPercent,
    string Status);
