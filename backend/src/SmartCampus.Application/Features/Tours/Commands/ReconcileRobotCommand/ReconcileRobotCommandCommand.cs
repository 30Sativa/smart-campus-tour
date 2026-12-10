using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReconcileRobotCommand;

public sealed record ReconcileRobotCommandCommand(Guid TourId, Guid CommandId, Guid Actor, ReconcileRobotCommandRequest Request)
    : ITourMutationCommand<TourMutationResult>;
