using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Commands.SweepMappingSession;

public sealed record SweepMappingSessionCommand(Guid SessionId) : ITourMutationCommand<bool>;
