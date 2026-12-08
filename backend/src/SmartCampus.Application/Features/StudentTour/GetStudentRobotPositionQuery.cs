using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// ADR-0091: where the Tour's robot is, in the map frame of <see cref="MapKey"/>. <see cref="Yaw"/> and
/// <see cref="HeadYaw"/> are radians, counter-clockwise; <see cref="HeadYaw"/> is the camera head's direction in that
/// frame and is null while the head reports no referenced PAN angle. <see cref="Stale"/> follows Fleet Sync freshness.
/// <see cref="At"/> is when the robot captured the pose. Nothing else about the robot is exposed.
/// </summary>
public sealed record StudentRobotPosition(double X, double Y, double Yaw, double? HeadYaw, bool Stale, DateTimeOffset At,
    string MapKey);

/// <summary>Null data while the Tour is not RUNNING, has no robot, or the robot has reported no pose.</summary>
public sealed record GetStudentRobotPositionQuery(Guid TourId, string? SessionToken) : IQuery<StudentRobotPosition?>;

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
