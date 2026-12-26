using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Mapping.Queries.ListDueMappingSessions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands.SweepMappingSession;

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
