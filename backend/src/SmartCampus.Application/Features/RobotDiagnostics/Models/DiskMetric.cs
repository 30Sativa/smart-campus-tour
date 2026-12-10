namespace SmartCampus.Application.Features.RobotDiagnostics;

public sealed record DiskMetric(
    string MountPoint,
    long TotalBytes,
    long AvailableFreeBytes,
    double UsedPercent);
