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

public sealed record TechnicalActionItem(
    string Type, // "HELD_ROBOT", "MAP_MISMATCH", "TOUR_ROBOT_NOT_READY", "ROBOT_NOT_READY", "MAP_WITHOUT_ROBOT", "POI_QUEUE", "ROUTE_QUEUE", "ROUTE_RERUN"
    string Severity, // "DANGER", "WARNING", "INFO"
    string Title,
    string Description,
    string? TargetId,
    string? LinkUrl);
