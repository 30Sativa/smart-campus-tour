using SmartCampus.Application.Common.Models;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Tours.Commands.PauseTourLeg;

public sealed record PauseTourLegCommand(Guid Id, Guid Actor, PauseTourLegRequest Request) : ITourMutationCommand<TourMutationResult>;
