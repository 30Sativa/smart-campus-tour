using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// "Ngừng sử dụng khu vực": retires every version of the area still in use, each the way a single version is retired
/// (ADR-0041), when no active robot holds one of them and no SCHEDULED/READY/RUNNING Tour runs on one. Nothing is deleted.
/// </summary>
public sealed record RetireMapAreaCommand(Guid ActorUserId, string AreaKey, RetireMapAreaRequest Request)
    : IPoiMutationCommand<MapAreaRetirementResult>;
