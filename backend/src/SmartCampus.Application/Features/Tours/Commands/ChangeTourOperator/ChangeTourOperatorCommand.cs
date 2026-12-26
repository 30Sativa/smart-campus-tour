using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ChangeTourOperator;

public sealed record ChangeTourOperatorCommand(Guid Id, Guid Actor, ChangeTourOperatorRequest Request) : ITourMutationCommand<TourMutationResult>;
