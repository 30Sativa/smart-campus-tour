using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Commands.StopMappingSession;

/// <summary>Kết thúc: queues the save-first StopMapping; the session waits in SAVING for the package.</summary>
public sealed record StopMappingSessionCommand(Guid ActorUserId, Guid SessionId) : ITourMutationCommand<MappingSessionView>;
