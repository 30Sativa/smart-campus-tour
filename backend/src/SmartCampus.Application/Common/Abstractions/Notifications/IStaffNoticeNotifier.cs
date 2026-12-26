using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>
/// Told after a <see cref="IStaffNoticeCommand"/> has committed. A hint only, like <c>TourUpdated</c>: no payload,
/// may be coalesced or lost, and the notifications API stays the source of truth.
/// </summary>
public interface IStaffNoticeNotifier
{
    void StaffNoticesChanged();
}
