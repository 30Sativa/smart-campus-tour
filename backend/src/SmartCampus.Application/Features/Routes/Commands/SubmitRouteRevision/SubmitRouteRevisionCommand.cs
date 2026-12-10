using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record SubmitRouteRevisionCommand(Guid ActorUserId, Guid RouteId, Guid RevisionId, RouteRevisionRequest Request)
    : IRouteMutationCommand<RouteRevisionView>, IRouteQueueCommand;
