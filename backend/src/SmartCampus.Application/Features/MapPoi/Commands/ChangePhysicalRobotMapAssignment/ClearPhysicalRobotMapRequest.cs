namespace SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;

public sealed record ClearPhysicalRobotMapRequest(Guid RequestId, int ExpectedConfigVersion);
