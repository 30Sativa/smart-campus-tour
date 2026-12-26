namespace SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;

public sealed record RobotRenameResult(Guid Id, string RobotCode, string DisplayName, int ConfigVersion);
