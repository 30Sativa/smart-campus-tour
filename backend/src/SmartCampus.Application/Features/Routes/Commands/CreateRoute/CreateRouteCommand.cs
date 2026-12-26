using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.CreateRoute;

public sealed record CreateRouteCommand(Guid ActorUserId, RouteInput Input) : IRouteMutationCommand<CreateRouteResult>;
