using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

public sealed record GetTechnicalDashboardQuery : IQuery<TechnicalDashboardDto>;
