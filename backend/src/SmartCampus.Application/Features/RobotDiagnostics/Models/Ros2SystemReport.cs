namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record Ros2SystemReport(
    string MiddlewareStatus, // "OK", "DEGRADED", "ERROR"
    IReadOnlyList<Ros2NodeStatus> Nodes,
    bool? TfValid,
    string? Nav2State); // "IDLE", "NAVIGATING", "ARRIVED", "FAILED", "UNKNOWN"
