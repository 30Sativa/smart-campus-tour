namespace SmartCampus.Application.Common.Abstractions.Invitations;

public sealed record InvitationCode(byte[] Hash, byte[] Protected);
