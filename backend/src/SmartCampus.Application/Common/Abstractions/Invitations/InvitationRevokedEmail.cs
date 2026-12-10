namespace SmartCampus.Application.Common.Abstractions.Invitations;

/// <summary>
/// A notice that one invitation's access code was revoked. Goes only to that row's own address; carries no code or
/// link and nothing about other rows. RecipientName is the row display name; SharedViewing marks a projector-room row.
/// </summary>
public sealed record InvitationRevokedEmail(Guid TourId, Guid InvitationId, Guid AttemptId, string Recipient, string TourName,
    DateTimeOffset ScheduledStartAt, string RecipientName, bool SharedViewing);
