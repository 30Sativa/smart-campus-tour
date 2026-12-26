using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;

public sealed record ListStaffNotificationsQuery(int Size) : IQuery<IReadOnlyList<StaffNotification>>;
