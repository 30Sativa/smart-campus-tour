using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.StudentTour;

public sealed class GetStudentRobotPositionQueryHandler(IStudentAccessRepository access, IStudentRobotPositionReader reader,
    IFleetTelemetryStore telemetry, IHeadCommandChannel head, IInvitationCodeService codes, InvitationSettings settings,
    FleetSyncSettings fleet, TimeProvider clock)
    : IRequestHandler<GetStudentRobotPositionQuery, StudentRobotPosition?>
{
    private static UnauthorizedException Invalid() =>
        new("Mã truy cập hoặc phiên không hợp lệ, đã hết hạn hoặc bị thu hồi.");

    public async Task<StudentRobotPosition?> Handle(GetStudentRobotPositionQuery query, CancellationToken ct)
    {
        if (!settings.Enabled || string.IsNullOrEmpty(query.SessionToken)) throw Invalid();
        var now = clock.GetUtcNow();
        // The same session rule as /view: a session of another Tour gets the same refusal.
        _ = await access.FindQuestionAccessAsync(query.TourId, codes.Hash("browser-session:" + query.SessionToken), now, ct)
            ?? throw Invalid();
        if (await reader.FindRunningTourRobotCodeAsync(query.TourId, ct) is not { } robotCode) return null;

        var snapshot = telemetry.GetLatest()
            .FirstOrDefault(item => string.Equals(item.Robot.RobotCode, robotCode, StringComparison.Ordinal));
        if (snapshot?.Report.Pose is not { } pose) return null;
        return new StudentRobotPosition(pose.X, pose.Y, pose.Yaw, HeadYaw(pose.Yaw, head.GetStatus(robotCode)),
            !FleetSyncFreshness.IsFresh(snapshot, now, fleet), pose.CapturedAt, snapshot.Report.MapKey);
    }

    /// <summary>The robot's yaw plus the head PAN angle (ADR-0045: positive left), wrapped to (-π, π].</summary>
    public static double? HeadYaw(double robotYaw, Features.FleetHead.HeadRobotStatus status)
    {
        if (!status.Connected || status.Head is not { Referenced: true, PanDeg: { } pan } || !double.IsFinite(pan)) return null;
        var yaw = robotYaw + pan * Math.PI / 180;
        yaw = Math.IEEERemainder(yaw, 2 * Math.PI);
        return yaw <= -Math.PI ? yaw + 2 * Math.PI : yaw;
    }
}
