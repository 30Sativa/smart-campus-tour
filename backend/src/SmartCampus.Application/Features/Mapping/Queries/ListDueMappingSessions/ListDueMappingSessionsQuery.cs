using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Queries.ListDueMappingSessions;

/// <summary>Sessions the sweeper must end now (ADR-0092 decision 12).</summary>
public sealed record ListDueMappingSessionsQuery : IQuery<IReadOnlyList<Guid>>;
