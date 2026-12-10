namespace SmartCampus.Application.Features.RobotDiagnostics;

public sealed record Ros2NodeStatus(
    string NodeName,
    string State, // "ACTIVE", "INACTIVE", "UNRESPONSIVE"
    double? RateHz);
