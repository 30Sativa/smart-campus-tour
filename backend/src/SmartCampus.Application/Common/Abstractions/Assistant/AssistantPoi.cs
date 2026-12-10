namespace SmartCampus.Application.Common.Abstractions.Assistant;

/// <summary>Approved POI content snapshotted when the question was accepted.</summary>
public sealed record AssistantPoi(Guid Id, string Name, string? Description, string? NarrationText);
