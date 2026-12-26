using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetHead.Models;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentRobotPosition;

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
            !FleetSyncFreshness.IsFresh(snapshot, now, fleet), pose.CapturedAt, snapshot.Report.MapKey,
            FreshPlannedPath(snapshot, now, fleet));
    }

    /// <summary>
    /// ADR-0082 freshness, the same rule the Staff projection marks <c>plannedPathFresh</c> with: the plan (its own or one
    /// carried over on the same leg) only while its capture is within <c>PoseFreshness</c>; an old plan is left out.
    /// </summary>
    public static IReadOnlyList<FleetPathPoint>? FreshPlannedPath(FleetTelemetrySnapshot snapshot, DateTimeOffset now,
        FleetSyncSettings fleet) =>
        snapshot.PlannedPath is { } path && now - path.CapturedAt <= fleet.PoseFreshness ? path.Points : null;

    /// <summary>The robot's yaw plus the head PAN angle (ADR-0045: positive left), wrapped to (-π, π].</summary>
    public static double? HeadYaw(double robotYaw, HeadRobotStatus status)
    {
        if (!status.Connected || status.Head is not { Referenced: true, PanDeg: { } pan } || !double.IsFinite(pan)) return null;
        var yaw = robotYaw + pan * Math.PI / 180;
        yaw = Math.IEEERemainder(yaw, 2 * Math.PI);
        return yaw <= -Math.PI ? yaw + 2 * Math.PI : yaw;
    }
}
