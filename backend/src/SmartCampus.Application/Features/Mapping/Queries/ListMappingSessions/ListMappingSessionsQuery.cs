using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Queries.ListMappingSessions;

/// <summary><paramref name="ActiveOnly"/>: RUNNING/SAVING; otherwise the newest <paramref name="Take"/> of any state.</summary>
public sealed record ListMappingSessionsQuery(bool ActiveOnly, int Take = 20) : IQuery<IReadOnlyList<MappingSessionView>>;
