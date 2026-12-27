using SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;

namespace SmartCampus.Application.Common.Abstractions.Messaging;

/// <summary>
/// A command whose success may append one of the <see cref="StaffNotificationActions"/> audit rows: Technical Staff
/// decided on something Staff prepared or depends on. After it commits, the Staff bells are told to re-read
/// (<c>StaffNotificationsUpdated</c> on <c>/hubs/operations</c>). A command that writes a new Staff notification
/// action must carry this marker; <c>StaffNoticeSignalTests</c> holds the list.
/// </summary>
public interface IStaffNoticeCommand
{
}
