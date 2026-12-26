using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ChangeTourCapacity;

public sealed record ChangeTourCapacityCommand(Guid Id, Guid Actor, ChangeTourCapacityRequest Request) : ITourMutationCommand<TourMutationResult>;
