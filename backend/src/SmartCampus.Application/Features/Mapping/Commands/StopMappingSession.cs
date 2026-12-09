using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands;

/// <summary>Kết thúc: queues the save-first StopMapping; the session waits in SAVING for the package.</summary>
public sealed record StopMappingSessionCommand(Guid ActorUserId, Guid SessionId) : ITourMutationCommand<MappingSessionView>;

public sealed class StopMappingSessionCommandHandler(IMappingSessionRepository sessions, MappingEventQueue events, TimeProvider clock)
    : IRequestHandler<StopMappingSessionCommand, MappingSessionView>
{
    public const string NotRunningCode = "MAPPING_SESSION_NOT_RUNNING";
    public const string NotStartedCode = "MAPPING_NOT_STARTED";

    public async Task<MappingSessionView> Handle(StopMappingSessionCommand command, CancellationToken ct)
    {
        var probe = await sessions.ReadAsync(command.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        await sessions.LockRobotAsync(probe.RobotId, ct);
        var session = await sessions.LockAsync(command.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        // A repeated Kết thúc returns the session as it is.
        if (session.State == MappingSessionStates.Saving || session.State == MappingSessionStates.Completed)
            return await ViewAsync(session.Id, ct);
        if (session.State != MappingSessionStates.Running)
            throw new ConflictException("Phiên quét đã kết thúc.", NotRunningCode);
        var commands = await sessions.ListSessionCommandsAsync(session.Id, ct);
        if (!MappingSessionLifecycle.RobotMapRunning(session, commands))
            throw new ConflictException("Robot chưa báo đã bắt đầu quét. Chờ robot bắt đầu rồi bấm Kết thúc, hoặc Hủy phiên.", NotStartedCode);
        if ((await sessions.LockOpenPrimaryCommandsAsync(session.RobotId, ct)).Count > 0)
            throw new ConflictException("Robot còn lệnh đang chạy; chờ robot báo xong rồi thử lại.", StartMappingSessionCommandHandler.CommandOpenCode);

        var now = clock.GetUtcNow();
        var stop = RobotCommand.StopMapping(session.RobotId, session.Id, now, command.ActorUserId);
        sessions.Add(stop);
        await sessions.FlushAsync(ct);
        session.BeginSaving(stop.Id);
        sessions.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId, RobotId = session.RobotId, EntityType = "MappingSession", EntityId = session.Id.ToString("D"),
            Action = "MAPPING_SESSION_STOP_REQUESTED", ResultCode = "SUCCESS", OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { session.AreaKey, commandId = stop.Id })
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
