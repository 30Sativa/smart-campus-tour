using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeactivatePhysicalRobot;

public sealed record DeactivatePhysicalRobotCommand(Guid RobotId, Guid ActorUserId, DeactivatePhysicalRobotRequest Request)
    : ICommand<RobotLifecycleResult>;
