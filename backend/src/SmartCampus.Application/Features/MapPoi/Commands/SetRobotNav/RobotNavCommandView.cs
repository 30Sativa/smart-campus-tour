namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;

public sealed record RobotNavCommandView(Guid CommandId, Guid RobotId, string Kind, string State);
