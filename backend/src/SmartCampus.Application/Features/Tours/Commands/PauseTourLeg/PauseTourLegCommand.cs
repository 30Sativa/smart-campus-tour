using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.PauseTourLeg;

public sealed record PauseTourLegCommand(Guid Id, Guid Actor, PauseTourLegRequest Request) : ITourMutationCommand<TourMutationResult>;
