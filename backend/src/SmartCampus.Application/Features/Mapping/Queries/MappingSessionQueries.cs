using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Mapping.Queries;

public sealed record GetMappingSessionQuery(Guid SessionId) : IQuery<MappingSessionView>;

/// <summary><paramref name="ActiveOnly"/>: RUNNING/SAVING; otherwise the newest <paramref name="Take"/> of any state.</summary>
public sealed record ListMappingSessionsQuery(bool ActiveOnly, int Take = 20) : IQuery<IReadOnlyList<MappingSessionView>>;

public sealed record GetMappingPreviewQuery(Guid SessionId) : IQuery<MappingPreviewFrame>;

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
