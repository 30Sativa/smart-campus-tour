using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record SetVersionedRouteAvailabilityCommand(Guid ActorUserId, Guid RouteId, bool IsActive, RouteAvailabilityRequest Request)
    : IRouteMutationCommand<RouteAvailabilityResult>, IRouteQueueCommand;
