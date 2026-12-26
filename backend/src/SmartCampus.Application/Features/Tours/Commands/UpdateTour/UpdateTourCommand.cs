using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.UpdateTour;

public sealed record UpdateTourCommand(Guid Id, Guid Actor, UpdateTourRequest Request) : ITourMutationCommand<TourMutationResult>;
