namespace SmartCampus.Application.Features.MapPoi.Commands.DeactivatePhysicalRobot;

public sealed record DeactivatePhysicalRobotRequest(Guid RequestId, int ExpectedConfigVersion, string Reason);
