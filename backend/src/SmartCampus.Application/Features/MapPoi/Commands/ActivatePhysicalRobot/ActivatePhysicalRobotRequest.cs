namespace SmartCampus.Application.Features.MapPoi.Commands.ActivatePhysicalRobot;

public sealed record ActivatePhysicalRobotRequest(Guid RequestId, int ExpectedConfigVersion);
