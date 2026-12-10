using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Common.Models;
using System.Globalization;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Domain.Entities;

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
