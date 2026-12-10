using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetTourTalk;

public sealed class GetStaffTourTalkAudioQueryHandler(ITourTalkReader reader, ITourTalkStore store)
    : IRequestHandler<GetStaffTourTalkAudioQuery, TourTalkAudio>
{
    public async Task<TourTalkAudio> Handle(GetStaffTourTalkAudioQuery query, CancellationToken ct)
    {
        _ = await reader.GetTourAsync(query.TourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        return TourTalkReadHelpers.RequireAudio(store.Find(query.TourId, query.MessageId));
    }
}
