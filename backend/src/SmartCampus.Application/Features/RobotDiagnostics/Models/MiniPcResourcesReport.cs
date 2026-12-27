namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record MiniPcResourcesReport(
    double? CpuPercent,
    MemoryMetric? Memory,
    GpuMetric? Gpu,
    DiskMetric? Disk,
    double? CpuTemperatureCelsius);
