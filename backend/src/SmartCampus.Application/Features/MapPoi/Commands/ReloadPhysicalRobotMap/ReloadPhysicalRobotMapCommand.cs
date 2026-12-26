using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReloadPhysicalRobotMap;

public sealed record ReloadPhysicalRobotMapCommand(Guid RobotId, Guid ActorUserId) : ICommand<RobotMapReloadResult>;
