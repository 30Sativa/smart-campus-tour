namespace SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;

/// <summary>ADR-0085: the display name changes at any time; the robot code never does.</summary>
public sealed record RenamePhysicalRobotRequest(Guid RequestId, int ExpectedConfigVersion, string DisplayName);
