using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record DeactivatePhysicalRobotCommand(Guid RobotId, Guid ActorUserId, DeactivatePhysicalRobotRequest Request)
    : ICommand<RobotLifecycleResult>;
