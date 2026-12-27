using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.CancelTour;

public sealed record CancelTourCommand(Guid Id, Guid Actor, CancelTourRequest Request) : ITourMutationCommand<TourMutationResult>;
