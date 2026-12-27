using SmartCampus.Application.Features.RobotDiagnostics.Models;

namespace SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

public sealed record RobotDiagnosticsReport(
    string RobotId,
    DateTimeOffset ReportedAt,
    MiniPcResourcesReport? MiniPc,
    Ros2SystemReport? Ros2,
    SensorHealthReport? Sensors,
    string? HostId = null,
    string? Hostname = null);
