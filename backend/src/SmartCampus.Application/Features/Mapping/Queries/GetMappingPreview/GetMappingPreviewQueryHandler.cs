using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Mapping.Queries.GetMappingPreview;

public sealed class GetMappingPreviewQueryHandler(IMappingSessionRepository sessions, IMappingPreviewStore previews)
    : IRequestHandler<GetMappingPreviewQuery, MappingPreviewFrame>
{
    public async Task<MappingPreviewFrame> Handle(GetMappingPreviewQuery query, CancellationToken ct)
    {
        _ = await sessions.ReadAsync(query.SessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét.", "MAPPING_SESSION_NOT_FOUND");
        return previews.Get(query.SessionId)
            ?? throw new NotFoundException("Chưa có bản đồ đang dựng.", "MAPPING_PREVIEW_NOT_FOUND");
    }
}
