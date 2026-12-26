namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed record TechnicalDashboardDto(
    DateTimeOffset CollectedAt,
    TechnicalKpiSummary Kpis,
    IReadOnlyList<TechnicalActionItem> ActionItems,
    IReadOnlyList<TechnicalRobotSummaryDto> Robots);
