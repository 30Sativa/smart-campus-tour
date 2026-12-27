namespace SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;

public sealed record AssignPhysicalRobotMapRequest(Guid RequestId, int ExpectedConfigVersion, Guid MapVersionId);
