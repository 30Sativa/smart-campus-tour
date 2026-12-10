using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.StaffNotifications;

public sealed class ListStaffNotificationsQueryHandler(IStaffNotificationReader reader)
    : IRequestHandler<ListStaffNotificationsQuery, IReadOnlyList<StaffNotification>>
{
    public Task<IReadOnlyList<StaffNotification>> Handle(ListStaffNotificationsQuery query, CancellationToken ct) =>
        reader.ListLatestAsync(StaffNotificationActions.All, query.Size, ct);
}
