namespace SmartCampus.Application.Common.Abstractions.Invitations;

/// <summary>One registration's T-24h notice. Counts only: no row name or address beyond the recipient.</summary>
public sealed record RosterExpiredEmail(Guid TourId, Guid AttemptId, Guid RegistrationId, string Recipient, string TourName,
    DateTimeOffset ScheduledStartAt, int ExpiredRows, int ExpiredEmailChanges);
