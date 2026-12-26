namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed record TechnicalActionItem(
    string Type, // "HELD_ROBOT", "MAP_MISMATCH", "TOUR_ROBOT_NOT_READY", "ROBOT_NOT_READY", "MAP_WITHOUT_ROBOT", "POI_QUEUE", "ROUTE_QUEUE", "ROUTE_RERUN"
    string Severity, // "DANGER", "WARNING", "INFO"
    string Title,
    string Description,
    string? TargetId,
    string? LinkUrl);
