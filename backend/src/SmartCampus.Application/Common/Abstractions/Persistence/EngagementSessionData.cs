namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// One browser session of the Tour: when it was last seen, how it ended, and which roster row opened it.
/// <see cref="RosterRowId"/> is internal for per-row reconnect/drop-off accuracy and is never returned in any API DTO.
/// </summary>
public sealed record EngagementSessionData(DateTimeOffset CreatedAt, DateTimeOffset? LastSeenAt, DateTimeOffset? EndedAt,
    string? EndReason, Guid? RosterRowId = null);
