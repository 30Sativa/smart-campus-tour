namespace SmartCampus.Application.Common.Abstractions.Invitations;

public interface IInvitationCodeService
{
    InvitationCode Create(Guid invitationId, int version);
    string Reveal(Guid invitationId, int version, byte[] protectedCode);
    byte[] Hash(string code);
}
