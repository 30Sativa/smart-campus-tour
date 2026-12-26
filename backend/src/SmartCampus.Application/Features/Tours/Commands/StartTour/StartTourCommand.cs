using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.StartTour;

public sealed record StartTourCommand(Guid Id, Guid Actor, StartTourRequest Request) : ITourMutationCommand<TourMutationResult>;
