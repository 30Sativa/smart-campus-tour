namespace SmartCampus.Application.Common.Abstractions.Invitations;

/// <summary>
/// Sanitized provider outcome: ACCEPTED is service acceptance, FAILED is confirmed rejection,
/// UNKNOWN is inconclusive delivery. Code is an adapter-owned diagnostic, never a provider body.
/// </summary>
public sealed record EmailSendResult(string Status, string Code);
