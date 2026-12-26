using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.CreateTour;

public sealed record CreateTourCommand(Guid Actor, CreateTourRequest Request) : ITourMutationCommand<TourMutationResult>;
