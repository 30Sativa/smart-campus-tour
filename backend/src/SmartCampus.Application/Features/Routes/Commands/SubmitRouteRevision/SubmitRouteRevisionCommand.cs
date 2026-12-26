using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;

public sealed record SubmitRouteRevisionCommand(Guid ActorUserId, Guid RouteId, Guid RevisionId, RouteRevisionRequest Request)
    : IRouteMutationCommand<RouteRevisionView>, IRouteQueueCommand;
