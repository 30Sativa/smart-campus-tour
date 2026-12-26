namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>ADR-0092 preview frame; <c>grid</c> and <c>robotPose</c> are optional (older bridges send only the PNG).</summary>
public sealed record FleetMappingPreviewRequest(Guid MappingSessionId, DateTimeOffset CapturedAt, string Png,
    FleetMappingPreviewGrid? Grid = null, FleetMappingRobotPose? RobotPose = null);
