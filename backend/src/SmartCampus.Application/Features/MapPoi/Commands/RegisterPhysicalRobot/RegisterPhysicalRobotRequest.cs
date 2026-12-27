namespace SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;

/// <summary>ADR-0085: the server allocates the robot code; a <c>robotCode</c> an older client still sends is ignored.</summary>
public sealed record RegisterPhysicalRobotRequest(string DisplayName);
