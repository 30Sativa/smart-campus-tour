namespace SmartCampus.Application.Features.RobotDiagnostics;

public sealed record RobotDiagnosticsSnapshot(
    string RobotCode,
    DateTimeOffset ReportedAt,
    DateTimeOffset ReceivedAt,
    MiniPcResourcesReport? MiniPc,
    Ros2SystemReport? Ros2,
    SensorHealthReport? Sensors);
