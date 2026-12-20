using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary><paramref name="Source"/> (ADR-0100 update): "manual" (default, picked on the map) or "lastSaved" ("Dùng lại").</summary>
public sealed record SetRobotInitialPoseRequest(decimal X, decimal Y, decimal YawDeg, string? Source = null);

public static class InitialPoseSources
{
    public const string Manual = "manual";
    public const string LastSaved = "lastSaved";
}

public sealed record SetRobotInitialPoseCommand(
    Guid RobotId,
    decimal X,
    decimal Y,
    decimal YawDeg,
    Guid ActorUserId,
    string? Source = null) : ITourMutationCommand<SetRobotInitialPoseResult>;

public sealed record SetRobotInitialPoseResult(
    Guid CommandId,
    Guid RobotId,
    string MapKey,
    string FrameId,
    decimal X,
    decimal Y,
    decimal Yaw,
    decimal YawDeg,
    string State);

public sealed class SetRobotInitialPoseCommandValidator : AbstractValidator<SetRobotInitialPoseCommand>
{
    public SetRobotInitialPoseCommandValidator()
    {
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c.YawDeg).InclusiveBetween(-360m, 360m)
            .WithMessage("Góc hướng (yawDeg) phải nằm trong khoảng -360 đến 360 độ.");
        RuleFor(c => c.Source).Must(source => source is null or InitialPoseSources.Manual or InitialPoseSources.LastSaved)
            .WithMessage("Nguồn vị trí (source) chỉ nhận manual hoặc lastSaved.");
    }
}

/// <summary>
/// Rule A3 (ADR-0100): queues a <see cref="RobotCommandKinds.SetInitialPose"/> command so the robot bridge publishes
/// <c>/initialpose</c> (PoseWithCovarianceStamped) while navigation is active.
/// </summary>
public sealed class SetRobotInitialPoseCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    IMapVersionRepository mapVersions,
    TimeProvider clock,
    IRouteRobotTestRepository? routeTests = null)
    : IRequestHandler<SetRobotInitialPoseCommand, SetRobotInitialPoseResult>
{
    public const string NavOffCode = "NAV_OFF";
    public const string NavNoMapCode = "NAV_NO_MAP";
    public const string PoiCheckActiveCode = "POI_CHECK_ACTIVE";
    public const string RouteTestActiveCode = "ROUTE_TEST_ACTIVE";
    public const string RobotBusyCode = "ROBOT_BUSY";
    public const string NoSavedPoseCode = "NO_SAVED_POSE";
    public const string DeactivatedCode = RobotLifecycleRules.DeactivatedCode;

    public async Task<SetRobotInitialPoseResult> Handle(SetRobotInitialPoseCommand command, CancellationToken ct)
    {
        var robot = await poiCheckRuns.LockPhysicalRobotAsync(command.RobotId, ct)
            ?? throw new NotFoundException("Không tìm thấy robot.", "ROBOT_NOT_FOUND");

        if (robot.IsDeactivated)
            throw new ConflictException($"Robot {robot.RobotCode} đã ngừng sử dụng.", DeactivatedCode);
        if (!robot.NavActive)
            throw new ConflictException("Bật dẫn đường trước khi đặt vị trí ban đầu.", NavOffCode);
        if (robot.AssignedMapVersionId is not { } mapVersionId)
            throw new ConflictException("Robot chưa được gán bản đồ.", NavNoMapCode);
        if (await poiCheckRuns.HasOpenPoiCheckRunAsync(robot.Id, ct))
            throw new ConflictException("Robot đang chạy kiểm tra POI.", PoiCheckActiveCode);
        if (routeTests is not null && await routeTests.HasOpenRunForRobotAsync(robot.Id, ct))
            throw new ConflictException("Robot đang chạy thử tuyến.", RouteTestActiveCode);
        if (robot.CurrentTourId is not null || await poiCheckRuns.HasActiveMappingSessionAsync(robot.Id, ct))
            throw new ConflictException("Robot đang bận thực hiện Tour hoặc quét bản đồ.", RobotBusyCode);

        var openNav = await poiCheckRuns.LockOpenNavCommandAsync(robot.Id, ct);
        var now = clock.GetUtcNow();
        if (openNav is not null)
        {
            if (openNav.Kind == RobotCommandKinds.SetInitialPose)
            {
                // Repeated placement always wins: supersede the previous uncompleted SetInitialPose.
                openNav.CancelSuperseded(now, "SUPERSEDED");
                await poiCheckRuns.FlushAsync(ct);
            }
            else if (IsStartNavConfirmedByTelemetry(openNav, robot))
            {
                // The robot answers StartNav ARRIVED from the same Nav2 state its telemetry reports, so telemetry saying
                // "nav on" after delivery means the start finished and only its result went missing (e.g. dropped on a
                // stream change after LoadMap). Close it ARRIVED with no reason: a late identical result is then an
                // exact repeat. Kept on the audit trail.
                openNav.Finish(RobotCommandStates.Arrived, now, null);
                poiCheckRuns.AddAuditLog(new AuditLog
                {
                    ActorUserId = command.ActorUserId,
                    RobotId = robot.Id,
                    Action = "ROBOT_NAV_START_CONFIRMED_BY_TELEMETRY",
                    EntityType = "RobotCommand",
                    EntityId = openNav.Id.ToString("D"),
                    ResultCode = "SUCCESS",
                    OccurredAt = now
                });
                await poiCheckRuns.FlushAsync(ct);
            }
            else
            {
                throw new ConflictException("Robot đang bật/tắt dẫn đường.", RobotBusyCode);
            }
        }
        else if (await poiCheckRuns.HasOpenPrimaryCommandAsync(robot.Id, ct))
        {
            throw new ConflictException("Robot đang có lệnh khác chưa hoàn tất.", RobotBusyCode);
        }

        var map = robot.AssignedMapVersion ?? await mapVersions.FindMapVersionAsync(mapVersionId, includePackage: false, ct)
            ?? throw new ConflictException("Không tìm thấy bản đồ đang gán cho robot.", NavNoMapCode);

        // ADR-0100 update: "Dùng lại" sends the pose the robot saved on this map; the stored value is what is published,
        // so a stale page cannot replay a pose of another map. A person always presses the button; nothing calls this alone.
        var source = command.Source ?? InitialPoseSources.Manual;
        var (x, y, yawDeg) = (command.X, command.Y, command.YawDeg);
        if (source == InitialPoseSources.LastSaved)
        {
            var saved = FleetSync.RobotSavedPose.ForAssignedMap(robot)
                ?? throw new ConflictException("Robot chưa có vị trí đã lưu trên bản đồ đang gán. Đặt lại vị trí trên bản đồ.", NoSavedPoseCode);
            (x, y, yawDeg) = (Math.Round((decimal)saved.X, 4), Math.Round((decimal)saved.Y, 4), Math.Round((decimal)saved.YawDeg, 3));
        }

        EnsureInsideMapBounds(map, x, y);

        var yawRad = NormalizeDegreesToRadians(yawDeg);
        var yawDegNormalized = NormalizeDegrees(yawDeg);

        var cmd = RobotCommand.SetInitialPose(
            robot.Id, map.MapKey, map.FrameId, x, y, yawRad, now, command.ActorUserId);
        poiCheckRuns.Add(cmd);
        poiCheckRuns.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            RobotId = robot.Id,
            Action = "ROBOT_INITIAL_POSE_SET",
            EntityType = "RobotCommand",
            EntityId = cmd.Id.ToString("D"),
            ResultCode = "SUCCESS",
            OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new
            {
                robot.RobotCode,
                map.MapKey,
                map.FrameId,
                x,
                y,
                yaw = yawRad,
                yawDeg = yawDegNormalized,
                source
            })
        });
        await poiCheckRuns.FlushAsync(ct);

        return new SetRobotInitialPoseResult(
            cmd.Id, robot.Id, map.MapKey, map.FrameId, x, y, yawRad, yawDegNormalized, cmd.State);
    }

    /// <summary>
    /// A delivered StartNav whose effect telemetry has already reported: NavActive turned on at or after the delivery.
    /// An undelivered StartNav, or a NavActive left over from before the delivery, proves nothing.
    /// </summary>
    public static bool IsStartNavConfirmedByTelemetry(RobotCommand openNav, Robot robot) =>
        openNav.Kind == RobotCommandKinds.StartNav &&
        openNav.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
        openNav.DeliveredAt is { } deliveredAt &&
        robot.NavActive &&
        robot.NavChangedAt is { } navChangedAt && navChangedAt >= deliveredAt;

    public static void EnsureInsideMapBounds(MapVersion map, decimal x, decimal y)
    {
        var dx = (double)(x - map.OriginX);
        var dy = (double)(y - map.OriginY);
        var angle = (double)map.OriginYaw;
        var res = (double)map.Resolution;
        if (!double.IsFinite(res) || res <= 0)
            throw new ValidationException([new ValidationFailure("position", "Độ phân giải bản đồ không hợp lệ.")]);

        var col = (Math.Cos(angle) * dx + Math.Sin(angle) * dy) / res;
        var rowFromBottom = (-Math.Sin(angle) * dx + Math.Cos(angle) * dy) / res;
        if (!double.IsFinite(col) || !double.IsFinite(rowFromBottom) ||
            col < 0 || rowFromBottom < 0 || col >= map.ImageWidth || rowFromBottom >= map.ImageHeight)
        {
            throw new ValidationException([
                new ValidationFailure("position", "Vị trí ban đầu nằm ngoài kích thước bản đồ đang gán.")
            ]);
        }
    }

    public static decimal NormalizeDegrees(decimal yawDeg)
    {
        var value = (double)yawDeg % 360.0;
        if (value > 180.0) value -= 360.0;
        else if (value <= -180.0) value += 360.0;
        return Math.Round((decimal)value, 3);
    }

    public static decimal NormalizeDegreesToRadians(decimal yawDeg)
    {
        var rad = (double)yawDeg * Math.PI / 180.0;
        var normalized = Math.Atan2(Math.Sin(rad), Math.Cos(rad));
        return Math.Round((decimal)normalized, 6);
    }
}
