using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotInitialPose;

public sealed record SetRobotInitialPoseCommand(
    Guid RobotId,
    decimal X,
    decimal Y,
    decimal YawDeg,
    Guid ActorUserId,
    string? Source = null) : ITourMutationCommand<SetRobotInitialPoseResult>;
