using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands;

/// <summary>Quét bằng robot: an existing area (<paramref name="AreaKey"/>) or a new one (<paramref name="NewArea"/>).</summary>
public sealed record StartMappingSessionCommand(Guid ActorUserId, Guid RequestId, Guid RobotId, string? AreaKey, NewMappingArea? NewArea)
    : ITourMutationCommand<MappingSessionView>;

public sealed record NewMappingArea(string AreaKey, string DisplayName);

public sealed class StartMappingSessionCommandValidator : AbstractValidator<StartMappingSessionCommand>
{
    public StartMappingSessionCommandValidator()
    {
        RuleFor(c => c.RequestId).NotEmpty();
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c).Must(c => string.IsNullOrWhiteSpace(c.AreaKey) != (c.NewArea is null))
            .WithName("areaKey").WithMessage("Chọn một khu vực có sẵn hoặc tạo khu vực mới, không cả hai.");
        RuleFor(c => c.AreaKey!).MaximumLength(80).When(c => !string.IsNullOrWhiteSpace(c.AreaKey));
        RuleFor(c => c.NewArea!.AreaKey).NotEmpty().MaximumLength(80).Matches("^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
            .When(c => c.NewArea is not null);
        RuleFor(c => c.NewArea!.DisplayName).NotEmpty().MaximumLength(150).When(c => c.NewArea is not null);
    }
}

/// <summary>
/// ADR-0092 decision 1: a robot scans only while it holds no map. It must be active, connected with its current key, free of
/// Tours and holds, not already scanning, and without an open command; one session per area. Queues StartMapping.
/// </summary>
public sealed class StartMappingSessionCommandHandler(IMappingSessionRepository sessions, IMapVersionRepository maps,
    MappingEventQueue events, TimeProvider clock) : IRequestHandler<StartMappingSessionCommand, MappingSessionView>
{
    public const string AssignedCode = "ROBOT_MAP_ASSIGNED";
    public const string AssignedMessage = "Bỏ gán bản đồ cho robot trước khi quét.";
    public const string RobotMappingCode = "ROBOT_MAPPING";
    public const string AreaMappingCode = "AREA_MAPPING";
    public const string NotConnectedCode = "ROBOT_NOT_CONNECTED";
    public const string InTourCode = "ROBOT_IN_TOUR";
    public const string ReservedCode = "ROBOT_RESERVED";
    public const string CommandOpenCode = "ROBOT_COMMAND_OPEN";
    public const string LoadMapSupersededReason = "MAPPING_STARTED";

    public async Task<MappingSessionView> Handle(StartMappingSessionCommand command, CancellationToken ct)
    {
        var areaKey = (command.AreaKey ?? command.NewArea!.AreaKey).Trim();
        await sessions.LockStartRequestAsync(command.ActorUserId, command.RequestId, ct);
        if (await sessions.FindByRequestAsync(command.ActorUserId, command.RequestId, ct) is { } prior)
        {
            if (prior.RobotId != command.RobotId || !string.Equals(prior.AreaKey, areaKey, StringComparison.Ordinal))
                throw new ConflictException("RequestId đã dùng cho một phiên quét khác.", "MAPPING_REQUEST_REPLAYED");
            return await ViewAsync(prior.Id, ct);
        }

        var now = clock.GetUtcNow();
        var area = await maps.LockAreaAsync(areaKey, ct);
        if (command.NewArea is { } newArea)
        {
            if (area is not null)
                throw new ConflictException($"Đã có khu vực mã {areaKey} ({area.DisplayName}). Chọn khu vực đó trong danh sách.", "MAP_AREA_EXISTS");
            var name = newArea.DisplayName.Trim();
            await maps.LockNewAreaNamesAsync(ct);
            var key = CreateMapVersionCommandHandler.AreaNameKey(name);
            if ((await maps.ListMapAreasAsync(ct)).FirstOrDefault(item => CreateMapVersionCommandHandler.AreaNameKey(item.DisplayName) == key) is { } taken)
                throw new ConflictException($"Đã có khu vực tên {taken.DisplayName} ({taken.AreaKey}). Chọn Khu vực đã có hoặc đặt tên khác.",
                    CreateMapVersionCommandHandler.AreaNameTakenCode);
            area = new MapArea { AreaKey = areaKey, DisplayName = name, CreatedByUserId = command.ActorUserId, CreatedAt = now };
            maps.Add(area);
        }
        else if (area is null)
        {
            throw new NotFoundException("Không tìm thấy khu vực bản đồ.", "MAP_AREA_NOT_FOUND");
        }

        await sessions.LockRobotAsync(command.RobotId, ct);
        var robot = await sessions.ReadPhysicalRobotAsync(command.RobotId, ct)
            ?? throw new NotFoundException("Không tìm thấy robot.", "ROBOT_NOT_FOUND");
        RobotLifecycleRules.EnsureActive(robot);
        if (await sessions.FindActiveForRobotAsync(robot.Id, ct) is { } running)
            throw new ConflictException($"Robot {robot.RobotCode} đang quét khu vực {running.AreaKey}.", RobotMappingCode);
        if (robot.AssignedMapVersionId is not null)
            throw new ConflictException(AssignedMessage, AssignedCode);
        if (robot.CredentialHash is null || robot.FirstAcceptedSyncAt is null)
            throw new ConflictException($"Robot {robot.RobotCode} chưa kết nối bằng khóa hiện tại. Chạy robot fleet setup trên MiniPC rồi chờ robot kết nối.", NotConnectedCode);
        if (robot.CurrentTourId is not null)
            throw new ConflictException($"Robot {robot.RobotCode} đang được dùng cho một Tour.", InTourCode);
        if (await sessions.FindEffectiveReservationTourNameAsync(robot.Id, now, ct) is { } reservedFor)
            throw new ConflictException($"Robot {robot.RobotCode} đang được giữ cho Tour {reservedFor}.", ReservedCode);
        if (await sessions.FindActiveForAreaAsync(areaKey, ct) is { } areaSession)
            throw new ConflictException($"Khu vực {area.DisplayName} đang được quét bởi robot khác.", AreaMappingCode,
                blockers: [new ConflictBlocker("MAPPING_SESSION", areaSession.Id.ToString("D"))]);
        foreach (var open in await sessions.LockOpenPrimaryCommandsAsync(robot.Id, ct))
        {
            // ADR-0092 decision 11: an undelivered LoadMap (typically the unload queued by Bỏ gán) is withdrawn.
            if (open.Kind == RobotCommandKinds.LoadMap && open.State == RobotCommandStates.Pending)
                open.CancelSuperseded(now, LoadMapSupersededReason);
            else
                throw new ConflictException($"Robot {robot.RobotCode} còn lệnh đang chạy; chờ robot báo xong rồi thử lại.", CommandOpenCode);
        }

        var session = MappingSession.Start(robot.Id, areaKey, command.ActorUserId, command.RequestId, now);
        sessions.Add(session);
        await sessions.FlushAsync(ct);
        // The session and its StartMapping point at each other: the session row first, then the command, then the link.
        var start = RobotCommand.StartMapping(robot.Id, session.Id, now, command.ActorUserId);
        sessions.Add(start);
        await sessions.FlushAsync(ct);
        session.StartCommandId = start.Id;
        sessions.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId, RobotId = robot.Id, CorrelationId = command.RequestId, EntityType = "MappingSession",
            EntityId = session.Id.ToString("D"), Action = "MAPPING_SESSION_STARTED", ResultCode = "SUCCESS", OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { robot.RobotCode, areaKey, newArea = command.NewArea is not null, commandId = start.Id })
        });
        await sessions.FlushAsync(ct);
        events.SessionUpdated(session.Id, session.State);
        return await ViewAsync(session.Id, ct);
    }

    private async Task<MappingSessionView> ViewAsync(Guid id, CancellationToken ct)
    {
        var read = await sessions.ReadAsync(id, ct) ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return MappingSessionView.From(read, await sessions.ListSessionCommandsAsync(id, ct), null);
    }
}
