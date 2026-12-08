using SmartCampus.Application.Common.Models;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Tours.Commands.RetryTourLeg;

public sealed record RetryTourLegCommand(Guid Id, Guid Actor, RetryTourLegRequest Request) : ITourMutationCommand<TourMutationResult>;
