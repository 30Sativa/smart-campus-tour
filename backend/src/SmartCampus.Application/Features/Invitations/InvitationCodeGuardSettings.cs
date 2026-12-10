using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Invitations;

public sealed record InvitationCodeGuardSettings(int MaxFailures = 5, int WindowMinutes = 10, int LockMinutes = 15);
