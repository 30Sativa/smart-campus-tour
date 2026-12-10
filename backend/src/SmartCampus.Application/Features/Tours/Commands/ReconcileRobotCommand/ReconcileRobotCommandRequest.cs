using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReconcileRobotCommand;

public sealed record ReconcileRobotCommandRequest(Guid RequestId, string Reason);
