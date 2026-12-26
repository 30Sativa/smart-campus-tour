using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;

namespace SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;

public sealed record RegisterPhysicalRobotCommand(Guid ActorUserId, RegisterPhysicalRobotRequest Request)
    : ICommand<PhysicalRobotOption>;
