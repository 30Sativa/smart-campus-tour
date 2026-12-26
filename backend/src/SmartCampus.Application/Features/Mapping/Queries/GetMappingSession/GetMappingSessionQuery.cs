using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Queries.GetMappingSession;

public sealed record GetMappingSessionQuery(Guid SessionId) : IQuery<MappingSessionView>;
