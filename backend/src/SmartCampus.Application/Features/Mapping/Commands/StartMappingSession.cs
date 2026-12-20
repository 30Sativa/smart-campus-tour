using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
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
/// ADR-0092 decision 1: a robot scans only while it holds no map. The robot-side conditions are
/// <see cref="MappingStartRules"/> (shared with the robot list's <c>mappingStart</c>); one session per area. Queues StartMapping.
/// </summary>
public sealed class StartMappingSessionCommandHandler(IMappingSessionRepository sessions, IMapVersionRepository maps,
    MappingEventQueue events, MappingSettings settings, IRobotCommandPollTracker polls, TimeProvider clock,
    IPoiCheckRunRepository? poiCheckRuns = null,
    Common.Abstractions.MapPoi.ITechnicalNavAndPoiCheckNotifier? navNotifier = null)
    : IRequestHandler<StartMappingSessionCommand, MappingSessionView>
{
    public const string AssignedCode = MappingStartRules.AssignedCode;
    public const string AssignedMessage = MappingStartRules.AssignedMessage;
    public const string RobotMappingCode = MappingStartRules.RobotMappingCode;
    public const string AreaMappingCode = "AREA_MAPPING";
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
            if ((await maps.ListAreasHoldingNamesAsync(ct)).FirstOrDefault(item => CreateMapVersionCommandHandler.AreaNameKey(item.DisplayName) == key) is { } taken)
                throw new ConflictException($"Đã có khu vực tên {taken.DisplayName} ({taken.AreaKey}). Chọn Khu vực đã có hoặc đặt tên khác.",
                    CreateMapVersionCommandHandler.AreaNameTakenCode);
            area = new MapArea { AreaKey = areaKey, DisplayName = name, CreatedByUserId = command.ActorUserId, CreatedAt = now };
            maps.Add(area);
        }
        else if (area is null)
        {
            throw new NotFoundException("Không tìm thấy khu vực bản đồ.", "MAP_AREA_NOT_FOUND");
        }
        else if (await sessions.IsAreaRetiredAsync(areaKey, ct))
        {
            // The scan would add an in-use version to an area retired as a whole (ADR-0097).
            throw new ConflictException($"{area.DisplayName}: {MappingErrorCodes.AreaRetiredMessage}", MappingErrorCodes.AreaRetired);
        }

        await sessions.LockRobotAsync(command.RobotId, ct);
        var robot = await sessions.ReadPhysicalRobotAsync(command.RobotId, ct)
            ?? throw new NotFoundException("Không tìm thấy robot.", "ROBOT_NOT_FOUND");
        var openCommands = await sessions.LockOpenPrimaryCommandsAsync(robot.Id, ct);
        var assignedMap = robot.AssignedMapVersionId is { } assignedId
            ? await maps.FindMapVersionAsync(assignedId, includePackage: false, ct)
            : null;
        var assignedVersionChecked = assignedMap is not null
            && await maps.HasPassedDeploymentCheckAsync(assignedMap.Id, ct);
        var reassignUnchecked = command.NewArea is null
            && assignedMap is not null
            && string.Equals(assignedMap.AreaKey, areaKey, StringComparison.OrdinalIgnoreCase)
            && !assignedVersionChecked;

        var facts = new MappingStartFacts(robot, polls.LastPollAt(robot.Id), await sessions.FindActiveForRobotAsync(robot.Id, ct),
            await sessions.FindEffectiveReservationTourNameAsync(robot.Id, now, ct), openCommands.Any(MappingStartRules.Blocks),
            TargetAreaKey: command.NewArea is null ? areaKey : null,
            AssignedAreaKey: assignedMap?.AreaKey,
            AssignedVersionChecked: assignedVersionChecked);
        if (MappingStartRules.Check(facts, now, settings) is { } block)
            throw new ConflictException(block.Message, block.Code);
        if (await sessions.FindActiveForAreaAsync(areaKey, ct) is { } areaSession)
            throw new ConflictException($"Khu vực {area.DisplayName} đang được quét bởi robot khác.", AreaMappingCode,
                blockers: [new ConflictBlocker("MAPPING_SESSION", areaSession.Id.ToString("D"))]);
        // ADR-0092 decision 11: an undelivered LoadMap (typically the unload queued by Bỏ gán) is withdrawn.
        foreach (var open in openCommands.Where(open => !MappingStartRules.Blocks(open)))
            open.CancelSuperseded(now, LoadMapSupersededReason);

        if (reassignUnchecked)
        {
            if (poiCheckRuns is not null)
            {
                var lockedRobot = await poiCheckRuns.LockPhysicalRobotAsync(robot.Id, ct);
                if (lockedRobot is not null)
                {
                    lockedRobot.AssignedMapVersionId = null;
                    lockedRobot.AssignedAreaKey = null;
                    lockedRobot.MapAssignedAt = null;
                    lockedRobot.MapAssignedByUserId = null;
                    lockedRobot.LastSavedPoseJson = null;
                    lockedRobot.LastSavedPoseAt = null;
                    lockedRobot.IsDispatchEnabled = false;
                    // ADR-0104: the assignment changed (read under UPDLOCK until commit), so raise the config version.
                    lockedRobot.ConfigVersion++;
                    if (lockedRobot.NavActive)
                    {
                        lockedRobot.NavActive = false;
                        lockedRobot.NavChangedAt = now;
                        navNotifier?.RobotNavUpdated(lockedRobot.Id, false, null);
                    }
                }
            }
            var session = MappingSession.Start(robot.Id, areaKey, command.ActorUserId, command.RequestId, now,
                reassignRobotAfterSave: true, replacedMapVersionId: assignedMap!.Id);
            sessions.Add(session);
            await sessions.FlushAsync(ct);
            // Queue unload LoadMap(null); StartMapping is queued once unload confirms or after 60 s (Rule A2).
            var unload = RobotCommand.LoadMap(robot.Id, null, null, null, null, now, command.ActorUserId);
            sessions.Add(unload);
            sessions.AddAuditLog(new AuditLog
            {
                ActorUserId = command.ActorUserId, RobotId = robot.Id, CorrelationId = command.RequestId, EntityType = "MappingSession",
                EntityId = session.Id.ToString("D"), Action = "MAPPING_SESSION_STARTED", ResultCode = "SUCCESS", OccurredAt = now,
                DataJson = JsonSerializer.Serialize(new { robot.RobotCode, areaKey, newArea = false, reassignRobotAfterSave = true, replacedMapVersionId = assignedMap.Id, unloadCommandId = unload.Id })
            });
            await sessions.FlushAsync(ct);
            events.SessionUpdated(session.Id, session.State);
            return await ViewAsync(session.Id, ct);
        }

        if (robot.NavActive && poiCheckRuns is not null)
        {
            var lockedRobot = await poiCheckRuns.LockPhysicalRobotAsync(robot.Id, ct);
            if (lockedRobot is not null && lockedRobot.NavActive)
            {
                lockedRobot.NavActive = false;
                lockedRobot.NavChangedAt = now;
                navNotifier?.RobotNavUpdated(lockedRobot.Id, false, null);
            }
        }

        var normalSession = MappingSession.Start(robot.Id, areaKey, command.ActorUserId, command.RequestId, now);
        sessions.Add(normalSession);
        await sessions.FlushAsync(ct);
        // The session and its StartMapping point at each other: the session row first, then the command, then the link.
        var start = RobotCommand.StartMapping(robot.Id, normalSession.Id, now, command.ActorUserId);
        sessions.Add(start);
        await sessions.FlushAsync(ct);
        normalSession.StartCommandId = start.Id;
        sessions.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId, RobotId = robot.Id, CorrelationId = command.RequestId, EntityType = "MappingSession",
            EntityId = normalSession.Id.ToString("D"), Action = "MAPPING_SESSION_STARTED", ResultCode = "SUCCESS", OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { robot.RobotCode, areaKey, newArea = command.NewArea is not null, commandId = start.Id })
        });
        await sessions.FlushAsync(ct);
        events.SessionUpdated(normalSession.Id, normalSession.State);
        return await ViewAsync(normalSession.Id, ct);
    }

    private async Task<MappingSessionView> ViewAsync(Guid id, CancellationToken ct)
    {
        var read = await sessions.ReadAsync(id, ct) ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return MappingSessionView.From(read, await sessions.ListSessionCommandsAsync(id, ct), null);
    }
}
