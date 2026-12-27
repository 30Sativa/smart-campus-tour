using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands.SweepMappingSession;

public sealed class SweepMappingSessionCommandHandler(IMappingSessionRepository sessions, IRobotCommandRepository robotCommands, IMappingPreviewStore previews,
    MappingSessionLifecycle lifecycle, MappingSettings mapping, FleetCommandSettings fleet, TimeProvider clock)
    : IRequestHandler<SweepMappingSessionCommand, bool>
{
    public async Task<bool> Handle(SweepMappingSessionCommand command, CancellationToken ct)
    {
        var probe = await sessions.ReadAsync(command.SessionId, ct);
        if (probe is null) return false;
        await sessions.LockRobotAsync(probe.RobotId, ct);
        if (await sessions.LockAsync(command.SessionId, ct) is not { } session) return false;
        var now = clock.GetUtcNow();
        if (MappingSessionSweep.DueReason(session, await robotCommands.ListForMappingSessionAsync(session.Id, ct),
                previews.Get(session.Id)?.ReceivedAt, now, mapping, fleet) is not { } reason)
            return false;
        await lifecycle.CloseAsync(session, MappingSessionStates.Failed, reason, null, null, now, ct);
        return true;
    }
}
