namespace SmartCampus.Application.Common.Abstractions.Invitations;

/// <summary>
/// A committed delivery claim. Recipient, recipient name and protected code are sensitive; never log this payload.
/// RecipientName is the roster row display name; GroupName/SchoolName come from that row's registration;
/// SharedViewing marks a shared projector-room row.
/// </summary>
public sealed record InvitationEmail(Guid TourId, Guid InvitationId, Guid AttemptId, string Recipient, string TourName,
    DateTimeOffset ScheduledStartAt, DateTimeOffset ExpiresAt, int AccessVersion, byte[] ProtectedCode,
    string RecipientName, string GroupName, string SchoolName, bool SharedViewing);
