using SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record RobotLifecycleResult(Guid Id, string RobotCode, DateTimeOffset? DeactivatedAt, string? DeactivationReason,
    int ConfigVersion, IReadOnlyList<RobotAffectedTour> AffectedTours);
