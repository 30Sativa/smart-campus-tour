namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told, the bell keeps polling.</summary>
public sealed class NoStaffNoticeNotifier : IStaffNoticeNotifier
{
    public void StaffNoticesChanged() { }
}
