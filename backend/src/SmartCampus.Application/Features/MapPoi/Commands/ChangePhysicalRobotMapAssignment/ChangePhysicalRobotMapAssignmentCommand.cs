using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;

public sealed record ChangePhysicalRobotMapAssignmentCommand(Guid RobotId, Guid ActorUserId, Guid RequestId,
    int ExpectedConfigVersion, Guid? MapVersionId) : ICommand<RobotMapAssignmentView>;
