using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;

public sealed record SetRobotNavCommand(Guid RobotId, Guid ActorUserId, bool Active) : ITourMutationCommand<RobotNavCommandView>;
