using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;

public sealed record SaveRouteRevisionCommand(Guid ActorUserId, Guid? RouteId, RouteRevisionDraftInput Input)
    : IRouteMutationCommand<RouteRevisionView>, IRouteQueueCommand;
