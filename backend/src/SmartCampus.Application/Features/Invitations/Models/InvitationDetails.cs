namespace SmartCampus.Application.Features.Invitations.Models;

public sealed record InvitationDetails(bool Enabled, bool CanIssue, IReadOnlyList<InvitationItem> Items);
