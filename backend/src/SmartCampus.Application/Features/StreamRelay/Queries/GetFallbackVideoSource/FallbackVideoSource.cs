using SmartCampus.Application.Features.StreamRelay.Queries.AuthorizeRelay;

namespace SmartCampus.Application.Features.StreamRelay.Queries.GetFallbackVideoSource;

/// <summary>What the relay host's on-demand publisher may play for a fallback path.</summary>
public sealed record FallbackVideoSource(RelayDecision Decision, string? Url = null);
