namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record MemoryMetric(
    long TotalBytes,
    long AvailableBytes,
    long UsedBytes,
    double UsedPercent);
