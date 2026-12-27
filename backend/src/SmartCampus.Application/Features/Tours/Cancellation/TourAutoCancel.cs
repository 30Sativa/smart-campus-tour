using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Cancellation;

public static class TourAutoCancel
{
    public const string Reason = "Không bắt đầu trong khung giờ, hệ thống tự huỷ.";
    public const string ResultCode = "SYSTEM_NO_START";
    /// <summary>A hold that ended longer ago than this is backlog: cancel it, but an email this late helps nobody.</summary>
    public static readonly TimeSpan NoticeCutoff = TimeSpan.FromHours(24);
    /// <summary>What a representative reads in the cancel email instead of the stored system <see cref="Reason"/>.</summary>
    public const string EmailReason = "Buổi tham quan không bắt đầu đúng giờ nên đã bị hủy. Đại học FPT sẽ liên hệ nếu sắp xếp lại.";

    /// <summary>
    /// The reason a cancel email shows. Only the system cancel (NULL actor with the system reason) is reworded; a Staff
    /// reason is sent as entered. The stored EndReason never changes.
    /// </summary>
    public static string NoticeReason(Guid? noticeActor, string? endReason) =>
        noticeActor is null && endReason == Reason ? EmailReason : endReason ?? "";

    /// <summary>
    /// The end of the robot hold: the active reservation's EndsAt, or the last Start minute without one. Never before the
    /// Start window closes, so the system cannot take a Tour Staff may still Start.
    /// </summary>
    public static DateTimeOffset HoldEndsAt(DateTimeOffset scheduledStartAt, DateTimeOffset? reservationEndsAt, TimeSpan startLateLimit)
    {
        var lastStart = scheduledStartAt + startLateLimit;
        return reservationEndsAt is { } endsAt && endsAt > lastStart ? endsAt : lastStart;
    }

    /// <summary>
    /// The Start deadline and the auto-cancel moment of a SCHEDULED/READY Tour, by the same rule Start and the cancel
    /// worker apply; null in any other state, where neither applies.
    /// </summary>
    public static TourSummary WithDeadlines(TourSummary summary, TimeSpan startLateLimit) =>
        summary.State is "SCHEDULED" or "READY"
            ? summary with
            {
                LatestStartAt = summary.ScheduledStartAt + startLateLimit,
                AutoCancelAt = HoldEndsAt(summary.ScheduledStartAt,
                    summary.Reservation is { ReleasedAt: null } active ? active.EndsAt : null, startLateLimit)
            }
            : summary with { LatestStartAt = null, AutoCancelAt = null };
}
