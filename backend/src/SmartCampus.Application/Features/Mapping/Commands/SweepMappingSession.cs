using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands;

/// <summary>Sessions the sweeper must end now (ADR-0092 decision 12).</summary>
public sealed record ListDueMappingSessionsQuery : IQuery<IReadOnlyList<Guid>>;

public sealed record SweepMappingSessionCommand(Guid SessionId) : ITourMutationCommand<bool>;

/// <summary>
/// A session is due when its robot gave no sign (a preview frame, or the issue of its pending step) for
/// Mapping:AbandonAfterMinutes — ROBOT_LOST — or when StopMapping ARRIVED but no package came within LegResultTimeout —
/// UPLOAD_MISSING. A delivered step that never answers closes by its own command timeout (START_TIMEOUT/STOP_TIMEOUT).
/// </summary>
public static class MappingSessionSweep
{
    public static string? DueReason(MappingSession session, IReadOnlyList<RobotCommand> commands, DateTimeOffset? lastPreview,
        DateTimeOffset now, MappingSettings mapping, FleetCommandSettings fleet)
    {
        if (!session.IsActive) return null;
        var pendingStep = commands.FirstOrDefault(c => c.IsOpen && c.State == RobotCommandStates.Pending);
        var lastSign = new[] { session.StartedAt, session.LastPreviewAt ?? DateTimeOffset.MinValue, lastPreview ?? DateTimeOffset.MinValue,
            pendingStep?.IssuedAt ?? DateTimeOffset.MinValue }.Max();
        if (session.State == MappingSessionStates.Saving)
        {
            var stop = commands.FirstOrDefault(c => c.Id == session.StopCommandId);
            if (stop is { State: RobotCommandStates.Arrived, CompletedAt: { } doneAt } && now - doneAt > fleet.LegResultTimeout)
                return MappingEndReasons.UploadMissing;
            if (stop is not { State: RobotCommandStates.Pending }) return null; // Delivered: its own timeout applies.
        }
        else if (commands.Any(c => c.IsOpen && c.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted))
        {
            return null;
        }
        return now - lastSign > mapping.AbandonAfter ? MappingEndReasons.RobotLost : null;
    }
}

public sealed class SweepMappingSessionHandlers(IMappingSessionRepository sessions, IMappingPreviewStore previews,
    MappingSessionLifecycle lifecycle, MappingSettings mapping, FleetCommandSettings fleet, TimeProvider clock)
    : IRequestHandler<ListDueMappingSessionsQuery, IReadOnlyList<Guid>>, IRequestHandler<SweepMappingSessionCommand, bool>
{
    public async Task<IReadOnlyList<Guid>> Handle(ListDueMappingSessionsQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var due = new List<Guid>();
        foreach (var session in await sessions.ListAsync(activeOnly: true, take: 100, ct))
            if (MappingSessionSweep.DueReason(session, await sessions.ListSessionCommandsAsync(session.Id, ct),
                    previews.Get(session.Id)?.ReceivedAt, now, mapping, fleet) is not null)
                due.Add(session.Id);
        return due;
    }

    public async Task<bool> Handle(SweepMappingSessionCommand command, CancellationToken ct)
    {
        var probe = await sessions.ReadAsync(command.SessionId, ct);
        if (probe is null) return false;
        await sessions.LockRobotAsync(probe.RobotId, ct);
        if (await sessions.LockAsync(command.SessionId, ct) is not { } session) return false;
        var now = clock.GetUtcNow();
        if (MappingSessionSweep.DueReason(session, await sessions.ListSessionCommandsAsync(session.Id, ct),
                previews.Get(session.Id)?.ReceivedAt, now, mapping, fleet) is not { } reason)
            return false;
        await lifecycle.CloseAsync(session, MappingSessionStates.Failed, reason, null, null, now, ct);
        return true;
    }
}
