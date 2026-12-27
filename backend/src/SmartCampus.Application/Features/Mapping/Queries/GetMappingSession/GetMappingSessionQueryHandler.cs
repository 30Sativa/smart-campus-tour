using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Mapping.Queries.GetMappingSession;

public sealed class GetMappingSessionQueryHandler(IMappingSessionRepository sessions, IRobotCommandRepository robotCommands, IMappingPreviewStore previews,
    IRobotCommandPollTracker polls)
    : IRequestHandler<GetMappingSessionQuery, MappingSessionView>
{
    public async Task<MappingSessionView> Handle(GetMappingSessionQuery query, CancellationToken ct)
    {
        var session = await sessions.ReadAsync(query.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return MappingSessionView.From(session, await robotCommands.ListForMappingSessionAsync(session.Id, ct), previews.Get(session.Id),
            polls.LastPollAt(session.RobotId));
    }
}
