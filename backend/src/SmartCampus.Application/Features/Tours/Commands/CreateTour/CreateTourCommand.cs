using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.CreateTour;

public sealed record CreateTourCommand(Guid Actor, CreateTourRequest Request) : ITourMutationCommand<TourMutationResult>;
