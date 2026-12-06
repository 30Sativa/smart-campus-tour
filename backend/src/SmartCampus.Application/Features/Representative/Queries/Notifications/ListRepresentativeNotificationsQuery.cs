using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.Application.Features.Representative.Queries.Notifications;

/// <summary>
/// One Staff decision on something the Representative asked for or depends on, read from the append-only audit log
/// and scoped to the Representative's own registrations. <see cref="Action"/> is the audit action code (the web words
/// it); <see cref="RegistrationId"/> is what the Representative opens. <see cref="RowName"/> is the invitee's display
/// name on the Representative's own roster. <see cref="Reason"/> is a fixed reason code, only for a rejected new-code
/// request (ADR-0086); free text and email addresses are never returned.
/// </summary>
public sealed record RepresentativeNotification(long Id, DateTimeOffset OccurredAt, string Action, string? ResultCode,
    Guid RegistrationId, string TourName, DateTimeOffset TourScheduledStartAt, string GroupName, string? RowName, string? Reason);

public sealed record ListRepresentativeNotificationsQuery(Guid Owner, int Size) : IQuery<IReadOnlyList<RepresentativeNotification>>;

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

public sealed class ListRepresentativeNotificationsQueryValidator : AbstractValidator<ListRepresentativeNotificationsQuery>
{
    public const int MaxSize = 50;

    public ListRepresentativeNotificationsQueryValidator() => RuleFor(query => query.Size).InclusiveBetween(1, MaxSize);
}

public sealed class ListRepresentativeNotificationsQueryHandler(IRepresentativeNotificationReader reader)
    : IRequestHandler<ListRepresentativeNotificationsQuery, IReadOnlyList<RepresentativeNotification>>
{
    public Task<IReadOnlyList<RepresentativeNotification>> Handle(ListRepresentativeNotificationsQuery query, CancellationToken ct) =>
        reader.ListLatestAsync(query.Owner, RepresentativeNotificationActions.All, query.Size, ct);
}
