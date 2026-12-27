using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ReopenTour;

public sealed record ReopenTourCommand(Guid Id, Guid Actor, ReopenTourRequest Request) : ITourMutationCommand<TourMutationResult>;
