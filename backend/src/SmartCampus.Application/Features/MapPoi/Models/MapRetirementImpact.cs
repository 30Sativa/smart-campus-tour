using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>What retiring a map version would affect or be blocked by (ADR-0041). Nothing listed is changed.</summary>
public sealed record MapRetirementImpact(
    Guid MapVersionId,
    IReadOnlyList<MapRetirementRoute> Routes,
    IReadOnlyList<MapRetirementRobot> AssignedRobots,
    IReadOnlyList<MapRetirementPendingPoi> PendingPois,
    IReadOnlyList<MapRetirementPendingRoute> PendingRoutes,
    IReadOnlyList<MapRetirementTour> UpcomingTours);
