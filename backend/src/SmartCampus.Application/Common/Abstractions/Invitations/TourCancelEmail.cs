namespace SmartCampus.Application.Common.Abstractions.Invitations;

/// <summary>One recipient of a cancellation notice. Carries no code or link: the Tour no longer grants access.</summary>
public sealed record TourCancelEmail(Guid TourId, Guid AttemptId, Guid RegistrationId, string Recipient, string TourName,
    DateTimeOffset ScheduledStartAt, string Reason, bool EndedEarly = false);
