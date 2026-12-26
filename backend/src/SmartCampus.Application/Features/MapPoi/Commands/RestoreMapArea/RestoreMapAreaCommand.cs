using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.RestoreMapArea;

/// <summary>
/// "Khôi phục" an area: reopens its newest retired version the way a single version is reopened. Other retired versions
/// are reopened one by one as before. An area with no retired version is returned unchanged.
/// </summary>
public sealed record RestoreMapAreaCommand(Guid ActorUserId, string AreaKey) : IPoiMutationCommand<MapAreaRestoreResult>;
