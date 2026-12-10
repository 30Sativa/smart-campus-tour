using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

/// <summary>
/// Per-invitation aggregate over every BrowserSession (closed ones included), without device/IP data.
/// The unended session is reported as stored; the caller decides whether its lease is still open.
/// </summary>
public sealed record ViewerSessionSummary(DateTimeOffset FirstEnteredAt, DateTimeOffset? LastSeenAt,
    DateTimeOffset? UnendedLastSeenAt, DateTimeOffset? UnendedExpiresAt);
