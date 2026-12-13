using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>What the start gate needs to know about one robot, read the same way by the start and by the robot list.</summary>
/// <param name="LastPollAt">The robot's newest Fleet Commands poll with its current key (in memory), or null.</param>
/// <param name="ActiveSession">Its RUNNING/SAVING scan, if any.</param>
/// <param name="ReservedForTourName">The Tour an effective reservation holds the robot for, if any.</param>
/// <param name="HasBlockingOpenCommand">An open primary command other than an undelivered LoadMap (which a start withdraws).</param>
public sealed record MappingStartFacts(
    Robot Robot, DateTimeOffset? LastPollAt, MappingSession? ActiveSession, string? ReservedForTourName, bool HasBlockingOpenCommand,
    string? TargetAreaKey = null, string? AssignedAreaKey = null, bool AssignedVersionChecked = false);

/// <summary>Why a scan cannot start on this robot now: the 409 code and its Vietnamese message.</summary>
public sealed record MappingStartBlock(string Code, string Message);

/// <summary>The robot list's answer to "may a scan start here now?"; <see cref="ReasonCode"/> is null when allowed.</summary>
public sealed record MappingStartView(bool Allowed, string? ReasonCode)
{
    public static MappingStartView From(MappingStartBlock? block) => new(block is null, block?.Code);
}

/// <summary>
/// ADR-0092 decision 1, the one place the robot-side start conditions live. <c>POST /api/technical/mapping-sessions</c>
/// refuses with the first unmet condition (409) and the robot list shows the same result as <c>mappingStart</c>, so the
/// web greys "Quét" for exactly the robots the server would refuse. Order: deactivated, key not confirmed, offline, map
/// assigned, already scanning, in a Tour, reserved, open command. The area check (AREA_MAPPING) depends on the chosen area
/// and stays in the start.
/// </summary>
public static class MappingStartRules
{
    public const string DeactivatedCode = MapPoi.RobotLifecycleRules.DeactivatedCode;
    public const string CredentialNotConfirmedCode = "ROBOT_CREDENTIAL_NOT_CONFIRMED";
    public const string OfflineCode = "ROBOT_OFFLINE";
    public const string AssignedCode = "ROBOT_MAP_ASSIGNED";
    public const string AssignedMessage = "Bỏ gán bản đồ cho robot trước khi quét.";
    public const string AssignedCheckedMessage = "đang gán bản đã kiểm, gỡ gán trước";
    public const string RobotMappingCode = "ROBOT_MAPPING";
    public const string InTourCode = "ROBOT_IN_TOUR";
    public const string ReservedCode = "ROBOT_RESERVED";
    public const string CommandOpenCode = "ROBOT_COMMAND_OPEN";

    public static MappingStartBlock? Check(MappingStartFacts facts, DateTimeOffset now, MappingSettings settings)
    {
        var robot = facts.Robot;
        if (robot.IsDeactivated)
            return new(DeactivatedCode, $"Robot {robot.RobotCode} đã ngừng sử dụng.");
        if (robot.CredentialHash is null || robot.FirstAcceptedSyncAt is null)
            return new(CredentialNotConfirmedCode,
                $"Robot {robot.RobotCode} chưa xác nhận kết nối bằng khóa hiện tại. Chạy robot fleet setup trên MiniPC rồi chờ robot kết nối.");
        if (facts.LastPollAt is not { } polled || now - polled > settings.OnlineWindow)
            return new(OfflineCode, facts.LastPollAt is null
                ? $"Robot {robot.RobotCode} chưa nhận lệnh từ khi máy chủ khởi động. Kiểm tra dịch vụ fleet trên MiniPC."
                : $"Robot {robot.RobotCode} mất kết nối: lần nhận lệnh cuối cách đây hơn {(int)settings.OnlineWindow.TotalSeconds} giây.");
        if (robot.AssignedMapVersionId is not null)
        {
            var sameTargetArea = !string.IsNullOrWhiteSpace(facts.TargetAreaKey)
                && string.Equals(facts.AssignedAreaKey, facts.TargetAreaKey, StringComparison.OrdinalIgnoreCase);
            if (!sameTargetArea)
                return new(AssignedCode, AssignedMessage);
            if (facts.AssignedVersionChecked)
                return new(AssignedCode, AssignedCheckedMessage);
        }
        if (facts.ActiveSession is { } running)
            return new(RobotMappingCode, $"Robot {robot.RobotCode} đang quét khu vực {running.AreaKey}.");
        if (robot.CurrentTourId is not null)
            return new(InTourCode, $"Robot {robot.RobotCode} đang được dùng cho một Tour.");
        if (facts.ReservedForTourName is { } tour)
            return new(ReservedCode, $"Robot {robot.RobotCode} đang được giữ cho Tour {tour}.");
        if (facts.HasBlockingOpenCommand)
            return new(CommandOpenCode, $"Robot {robot.RobotCode} còn lệnh đang chạy; chờ robot báo xong rồi thử lại.");
        return null;
    }

    /// <summary>An open command blocks a start unless it is an undelivered LoadMap, which the start withdraws (decision 11).</summary>
    public static bool Blocks(RobotCommand open) =>
        open.IsOpen && open.Kind != RobotCommandKinds.Cancel &&
        !(open.Kind == RobotCommandKinds.LoadMap && open.State == RobotCommandStates.Pending);
}
