using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RenamePhysicalRobotCommand(Guid RobotId, Guid ActorUserId, RenamePhysicalRobotRequest Request)
    : ICommand<RobotRenameResult>;
