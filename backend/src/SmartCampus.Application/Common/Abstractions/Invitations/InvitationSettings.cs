namespace SmartCampus.Application.Common.Abstractions.Invitations;

public sealed record InvitationSettings(bool Enabled, int ExpiryHoursAfterStart, int SessionIdleMinutes = 10);
