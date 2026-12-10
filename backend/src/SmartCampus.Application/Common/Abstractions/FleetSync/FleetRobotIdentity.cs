namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record FleetRobotIdentity(
    string RobotCode,
    string SourceType,
    string? DisplayName,
    bool NeedsInspection,
    string? AssignedMapKey = null,
    string? AssignedFrameId = null);
