using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands;

/// <summary>Hủy (ADR-0092 decision 5): no map version; the robot gets a discard StopMapping when its "robot map" may run.</summary>
public sealed record CancelMappingSessionCommand(Guid ActorUserId, Guid SessionId, string? Reason) : ITourMutationCommand<MappingSessionView>;

public sealed class CancelMappingSessionCommandValidator : AbstractValidator<CancelMappingSessionCommand>
{
    public CancelMappingSessionCommandValidator() => RuleFor(c => c.Reason).MaximumLength(500);
}

public sealed class CancelMappingSessionCommandHandler(IMappingSessionRepository sessions, MappingSessionLifecycle lifecycle,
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
        return MappingSessionView.From(read, await sessions.ListSessionCommandsAsync(id, ct), null);
    }
}
