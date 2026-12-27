using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;

public sealed record CreateMapVersionCommand(Guid ActorUserId, CreateMapVersionRequest Request)
    : IPoiMutationCommand<MapVersionView>;
