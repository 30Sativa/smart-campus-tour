namespace SmartCampus.Application.Features.RobotDiagnostics;

public sealed record MemoryMetric(
    long TotalBytes,
    long AvailableBytes,
    long UsedBytes,
    double UsedPercent);
