using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Tours.Commands.ChangeTourCapacity;

public sealed record ChangeTourCapacityCommand(Guid Id, Guid Actor, ChangeTourCapacityRequest Request) : ITourMutationCommand<TourMutationResult>;
