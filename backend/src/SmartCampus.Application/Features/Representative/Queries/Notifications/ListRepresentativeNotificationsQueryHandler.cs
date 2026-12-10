using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.Application.Features.Representative.Queries.Notifications;

public sealed class ListRepresentativeNotificationsQueryHandler(IRepresentativeNotificationReader reader)
    : IRequestHandler<ListRepresentativeNotificationsQuery, IReadOnlyList<RepresentativeNotification>>
{
    public Task<IReadOnlyList<RepresentativeNotification>> Handle(ListRepresentativeNotificationsQuery query, CancellationToken ct) =>
        reader.ListLatestAsync(query.Owner, RepresentativeNotificationActions.All, query.Size, ct);
}
