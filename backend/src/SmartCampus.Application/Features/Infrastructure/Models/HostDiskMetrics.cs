namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record HostDiskMetrics(
    string MountPoint,
    string DriveFormat,
    long TotalBytes,
    long AvailableFreeBytes,
    long UsedBytes,
    double UsedPercent,
    string Status);
