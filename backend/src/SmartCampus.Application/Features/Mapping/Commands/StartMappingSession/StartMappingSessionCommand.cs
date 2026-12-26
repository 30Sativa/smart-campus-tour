using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Commands.StartMappingSession;

/// <summary>Quét bằng robot: an existing area (<paramref name="AreaKey"/>) or a new one (<paramref name="NewArea"/>).</summary>
public sealed record StartMappingSessionCommand(Guid ActorUserId, Guid RequestId, Guid RobotId, string? AreaKey, NewMappingArea? NewArea)
    : ITourMutationCommand<MappingSessionView>;
