using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours.Commands.ChangeTourOperator;

public sealed record ChangeTourOperatorCommand(Guid Id, Guid Actor, ChangeTourOperatorRequest Request) : ITourMutationCommand<TourMutationResult>;
