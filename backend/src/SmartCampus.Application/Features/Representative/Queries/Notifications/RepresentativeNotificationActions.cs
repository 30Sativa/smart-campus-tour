using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.Application.Features.Representative.Queries.Notifications;

/// <summary>
/// The audit actions that are a Representative's news: Staff answered a request or changed a code on their roster.
/// Registration review results are not here: the Representative already reads them from the registration list.
/// Adding an action here is a public contract change (docs/architecture.md).
/// </summary>
public static class RepresentativeNotificationActions
{
    public const string ReissueRequestDecided = InvitationReissueRequests.Decided;
    public const string ResendRequestDecided = InvitationResendRequests.Decided;
    public const string InvitationReissued = "INVITATION_REISSUE";
    public const string InvitationRevoked = "INVITATION_REVOKE";
    public const string EmailChangeAccepted = "ROSTER_EMAIL_CHANGE_ACCEPTED";
    public const string EmailChangeRejected = "ROSTER_EMAIL_CHANGE_REJECTED";

    public static readonly IReadOnlyList<string> All =
        [ReissueRequestDecided, ResendRequestDecided, InvitationReissued, InvitationRevoked, EmailChangeAccepted, EmailChangeRejected];
}
