using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Mapping.Queries.ListMappingSessions;

public sealed class ListMappingSessionsQueryHandler(IMappingSessionRepository sessions, IRobotCommandRepository robotCommands, IMappingPreviewStore previews,
    IRobotCommandPollTracker polls)
    : IRequestHandler<ListMappingSessionsQuery, IReadOnlyList<MappingSessionView>>
{
    public async Task<IReadOnlyList<MappingSessionView>> Handle(ListMappingSessionsQuery query, CancellationToken ct)
    {
        var list = new List<MappingSessionView>();
        foreach (var session in await sessions.ListAsync(query.ActiveOnly, Math.Clamp(query.Take, 1, 100), ct))
            list.Add(MappingSessionView.From(session, await robotCommands.ListForMappingSessionAsync(session.Id, ct), previews.Get(session.Id),
                polls.LastPollAt(session.RobotId)));
        return list;
    }
}
