namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotInitialPose;

public sealed record SetRobotInitialPoseResult(
    Guid CommandId,
    Guid RobotId,
    string MapKey,
    string FrameId,
    decimal X,
    decimal Y,
    decimal Yaw,
    decimal YawDeg,
    string State);
