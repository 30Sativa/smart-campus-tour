using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Commands.CancelMappingSession;

/// <summary>Hủy (ADR-0092 decision 5): no map version; the robot gets a discard StopMapping when its "robot map" may run.</summary>
public sealed record CancelMappingSessionCommand(Guid ActorUserId, Guid SessionId, string? Reason) : ITourMutationCommand<MappingSessionView>;
