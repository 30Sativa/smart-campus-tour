namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record GpuMetric(
    bool Supported,
    double? UtilizationPercent,
    double? TemperatureCelsius,
    double? MemoryUsedPercent,
    string? ModelName);
