using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;

public sealed record RenamePhysicalRobotCommand(Guid RobotId, Guid ActorUserId, RenamePhysicalRobotRequest Request)
    : ICommand<RobotRenameResult>;
