using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;

namespace SmartCampus.Application.Features.Mapping.Queries.ListDueMappingSessions;

public sealed class ListDueMappingSessionsQueryHandler(IMappingSessionRepository sessions, IRobotCommandRepository robotCommands, IMappingPreviewStore previews,
    MappingSettings mapping, FleetCommandSettings fleet, TimeProvider clock)
    : IRequestHandler<ListDueMappingSessionsQuery, IReadOnlyList<Guid>>
{
    public async Task<IReadOnlyList<Guid>> Handle(ListDueMappingSessionsQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var due = new List<Guid>();
        foreach (var session in await sessions.ListAsync(activeOnly: true, take: 100, ct))
            if (MappingSessionSweep.DueReason(session, await robotCommands.ListForMappingSessionAsync(session.Id, ct),
                    previews.Get(session.Id)?.ReceivedAt, now, mapping, fleet) is not null)
                due.Add(session.Id);
        return due;
    }
}
