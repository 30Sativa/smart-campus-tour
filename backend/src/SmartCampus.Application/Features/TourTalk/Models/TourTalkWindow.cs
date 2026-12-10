using System.Text;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk;

/// <summary>
/// When the channel takes messages (ADR-0070): while the Tour is RUNNING, and in the waiting room from
/// <see cref="WaitingRoomLead"/> before the scheduled start of a SCHEDULED or READY Tour, the same window as Q&amp;A.
/// Reading stays possible after it closes.
/// </summary>
public static class TourTalkWindow
{
    public static readonly TimeSpan WaitingRoomLead = TimeSpan.FromMinutes(15);
    public const string OpensLaterCode = "TALK_OPENS_LATER";
    public const string ClosedCode = "TALK_CLOSED";

    public static bool IsOpen(string tourState, DateTimeOffset scheduledStartAt, DateTimeOffset now) =>
        tourState == "RUNNING" || tourState is "SCHEDULED" or "READY" && now >= scheduledStartAt - WaitingRoomLead;

    public static void EnsureOpen(string tourState, DateTimeOffset scheduledStartAt, DateTimeOffset now)
    {
        if (IsOpen(tourState, scheduledStartAt, now)) return;
        if (tourState is "SCHEDULED" or "READY")
            throw new ConflictException(
                $"Kênh trò chuyện mở từ {WaitingRoomLead.TotalMinutes:0} phút trước giờ bắt đầu buổi tham quan.", OpensLaterCode);
        throw new ConflictException("Buổi tham quan đã kết thúc nên kênh trò chuyện đã đóng.", ClosedCode);
    }
}
