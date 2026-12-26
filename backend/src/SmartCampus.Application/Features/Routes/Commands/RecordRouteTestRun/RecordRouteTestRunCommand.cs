using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.RecordRouteTestRun;

public sealed record RecordRouteTestRunCommand(Guid ActorUserId, Guid RouteId, Guid RevisionId, RouteRunRequest Request)
    : IRouteMutationCommand<RouteRevisionView>, IStaffNoticeCommand, IRouteQueueCommand;
