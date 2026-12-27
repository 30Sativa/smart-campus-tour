using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Tours.Execution;

public static class TourOperatorPresencePolicy
{
    public const string StillConnected = "OPERATOR_STILL_CONNECTED";

    // #470: a RUNNING Tour with no presence record counts as disconnected since Tour.StartedAt, so the backup window
    // still has to pass. With neither timestamp there is no evidence of any interval and backup Staff are refused.
    public static bool CanEndAsBackup(DateTimeOffset? lastSeen, DateTimeOffset? startedAt, DateTimeOffset now, int minutes) =>
        (lastSeen ?? startedAt) is { } since && now - since >= TimeSpan.FromMinutes(minutes);

    public static void EnsureBackupAllowed(DateTimeOffset? lastSeen, DateTimeOffset? startedAt, DateTimeOffset now, int minutes)
    {
        if (CanEndAsBackup(lastSeen, startedAt, now, minutes)) return;
        var since = lastSeen ?? startedAt;
        var message = lastSeen is { } seen
            ? $"Người vận hành vẫn đang kết nối (lần cuối {CampusTime(seen)})."
            : since is { } started
                ? $"Chưa ghi nhận kết nối của người vận hành kể từ khi Tour bắt đầu ({CampusTime(started)})."
                : "Chưa ghi nhận kết nối của người vận hành.";
        // operatorLastSeenAt stays empty without a heartbeat: StartedAt is not an observed contact.
        throw new ConflictException(
            $"{message} Chỉ kết thúc sớm thay được sau {minutes} phút mất kết nối.",
            StillConnected, new Dictionary<string, string[]>
            {
                ["operatorLastSeenAt"] = lastSeen is { } last ? [last.ToString("O")] : [],
                ["allowedAt"] = since is { } from ? [from.AddMinutes(minutes).ToString("O")] : []
            });
    }

    private static string CampusTime(DateTimeOffset at) => at.ToOffset(TimeSpan.FromHours(7)).ToString("HH:mm:ss");
}
