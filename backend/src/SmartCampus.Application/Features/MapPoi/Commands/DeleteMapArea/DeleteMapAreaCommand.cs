using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeleteMapArea;

/// <summary>
/// "Xóa khu vực": only an area nothing refers to (never assigned to a robot, even if cleared since; no deployment check,
/// POI, route, Tour or running scan). Deletes the area, its versions with their packages and its finished scan sessions.
/// </summary>
public sealed record DeleteMapAreaCommand(Guid ActorUserId, string AreaKey) : IPoiMutationCommand<MapAreaDeleteResult>;
