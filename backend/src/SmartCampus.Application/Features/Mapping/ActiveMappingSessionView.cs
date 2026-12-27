namespace SmartCampus.Application.Features.Mapping;

/// <summary>The robot list's line for a robot that is scanning.</summary>
public sealed record ActiveMappingSessionView(Guid Id, string AreaKey, string AreaName, string State, DateTimeOffset StartedAt,
    DateTimeOffset? FirstPreviewAt);
