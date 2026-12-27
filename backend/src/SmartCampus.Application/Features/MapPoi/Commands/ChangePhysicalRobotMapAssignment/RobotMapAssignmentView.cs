using SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

namespace SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;

public sealed record RobotMapAssignmentView(Guid Id, string RobotCode, Guid? AssignedMapVersionId,
    string? AssignedAreaName, int? AssignedVersionNumber, string? AssignedMapKey, string? AssignedFrameId,
    DateTimeOffset? MapAssignedAt, string? MapAssignedByName, int ConfigVersion,
    IReadOnlyList<RobotAffectedTour> AffectedTours);
