namespace SmartCampus.Application.Common.Abstractions.Assistant;

/// <summary>
/// What the backend sends to ai-assistant (docs/architecture.md §7.1). It never carries roster data,
/// email, access codes, session tokens or account identities.
/// </summary>
public sealed record AssistantQuestion(Guid RequestId, string Question, IReadOnlyList<AssistantTurn> RecentTurns,
    AssistantPoi? Poi);
