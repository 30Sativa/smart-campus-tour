using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands.CancelMappingSession;

public sealed class CancelMappingSessionCommandHandler(IMappingSessionRepository sessions, IRobotCommandRepository robotCommands, MappingSessionLifecycle lifecycle,
    TimeProvider clock) : IRequestHandler<CancelMappingSessionCommand, MappingSessionView>
{
    public const string EndedCode = "MAPPING_SESSION_ENDED";

    public async Task<MappingSessionView> Handle(CancelMappingSessionCommand command, CancellationToken ct)
    {
        var probe = await sessions.ReadAsync(command.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        await sessions.LockRobotAsync(probe.RobotId, ct);
        var session = await sessions.LockAsync(command.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        if (session.State == MappingSessionStates.Cancelled) return await ViewAsync(session.Id, ct);
        if (!session.IsActive)
            throw new ConflictException(session.State == MappingSessionStates.Completed
                ? "Phiên quét đã xong và đã tạo phiên bản bản đồ." : "Phiên quét đã kết thúc.", EndedCode);
        var note = string.IsNullOrWhiteSpace(command.Reason) ? null : command.Reason.Trim();
        await lifecycle.CloseAsync(session, MappingSessionStates.Cancelled, MappingEndReasons.CancelledByStaff, note,
            command.ActorUserId, clock.GetUtcNow(), ct);
        await sessions.FlushAsync(ct);
        return await ViewAsync(session.Id, ct);
    }

    private async Task<MappingSessionView> ViewAsync(Guid id, CancellationToken ct)
    {
        var read = await sessions.ReadAsync(id, ct) ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return MappingSessionView.From(read, await robotCommands.ListForMappingSessionAsync(id, ct), null);
    }
}
