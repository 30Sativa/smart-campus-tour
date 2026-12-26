namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record DiskMetric(
    string MountPoint,
    long TotalBytes,
    long AvailableFreeBytes,
    double UsedPercent);
