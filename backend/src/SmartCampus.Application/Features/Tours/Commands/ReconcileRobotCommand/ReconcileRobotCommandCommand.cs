using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ReconcileRobotCommand;

public sealed record ReconcileRobotCommandCommand(Guid TourId, Guid CommandId, Guid Actor, ReconcileRobotCommandRequest Request)
    : ITourMutationCommand<TourMutationResult>;
