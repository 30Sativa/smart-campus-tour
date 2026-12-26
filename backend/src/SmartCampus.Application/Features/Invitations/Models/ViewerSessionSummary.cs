namespace SmartCampus.Application.Features.Invitations.Models;

/// <summary>
/// Per-invitation aggregate over every BrowserSession (closed ones included), without device/IP data.
/// The unended session is reported as stored; the caller decides whether its lease is still open.
/// </summary>
public sealed record ViewerSessionSummary(DateTimeOffset FirstEnteredAt, DateTimeOffset? LastSeenAt,
    DateTimeOffset? UnendedLastSeenAt, DateTimeOffset? UnendedExpiresAt);
