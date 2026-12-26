namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed record TechnicalKpiSummary(
    int TotalRobots,
    int ConnectedRobots,
    int AwaitingDataRobots,
    int DisconnectedRobots,
    int UnconfirmedRobots,
    int HeldForInspectionCount,
    int PendingPoiVerificationsCount,
    int PendingRouteTestsCount,
    int ActiveMapVersionsCount,
    int RouteRerunsCount = 0,
    int WrongMapRobots = 0);
