using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Mapping.Queries.GetMappingPreview;
using SmartCampus.Application.Features.Mapping.Queries.ListMappingSessions;

namespace SmartCampus.Application.Features.Mapping.Queries.GetMappingSession;

public sealed class MappingSessionQueryHandlers(IMappingSessionRepository sessions, IMappingPreviewStore previews,
    IRobotCommandPollTracker? polls = null)
    : IRequestHandler<GetMappingSessionQuery, MappingSessionView>,
      IRequestHandler<ListMappingSessionsQuery, IReadOnlyList<MappingSessionView>>,
      IRequestHandler<GetMappingPreviewQuery, MappingPreviewFrame>
{
    public async Task<MappingSessionView> Handle(GetMappingSessionQuery query, CancellationToken ct)
    {
        var session = await sessions.ReadAsync(query.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return MappingSessionView.From(session, await sessions.ListSessionCommandsAsync(session.Id, ct), previews.Get(session.Id),
            polls?.LastPollAt(session.RobotId));
    }

    public async Task<IReadOnlyList<MappingSessionView>> Handle(ListMappingSessionsQuery query, CancellationToken ct)
    {
        var list = new List<MappingSessionView>();
        foreach (var session in await sessions.ListAsync(query.ActiveOnly, Math.Clamp(query.Take, 1, 100), ct))
            list.Add(MappingSessionView.From(session, await sessions.ListSessionCommandsAsync(session.Id, ct), previews.Get(session.Id),
            polls?.LastPollAt(session.RobotId)));
        return list;
    }

    public async Task<MappingPreviewFrame> Handle(GetMappingPreviewQuery query, CancellationToken ct)
    {
        _ = await sessions.ReadAsync(query.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return previews.Get(query.SessionId)
            ?? throw new NotFoundException("Chưa có bản đồ đang dựng.", "MAPPING_PREVIEW_NOT_FOUND");
    }
}
