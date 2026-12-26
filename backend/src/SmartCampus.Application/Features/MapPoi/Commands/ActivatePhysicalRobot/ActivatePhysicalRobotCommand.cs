using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ActivatePhysicalRobot;

public sealed record ActivatePhysicalRobotCommand(Guid RobotId, Guid ActorUserId, ActivatePhysicalRobotRequest Request)
    : ICommand<RobotLifecycleResult>;
