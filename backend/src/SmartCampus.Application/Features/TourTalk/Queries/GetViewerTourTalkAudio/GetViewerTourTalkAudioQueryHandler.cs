using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetViewerTourTalkAudio;

public sealed class GetViewerTourTalkAudioQueryHandler(
    ITourTalkReader reader,
    IInvitationCodeService codes,
    InvitationSettings settings,
    ITourTalkStore store,
    TimeProvider clock) : IRequestHandler<GetViewerTourTalkAudioQuery, TourTalkAudio>
{
    public async Task<TourTalkAudio> Handle(GetViewerTourTalkAudioQuery query, CancellationToken ct)
    {
        var viewer = await TourTalkViewerAccess.ResolveAsync(reader, codes, settings, query.TourId, query.SessionToken,
            clock.GetUtcNow(), ct);
        var entry = store.Find(query.TourId, query.MessageId);
        return TourTalkReadHelpers.RequireAudio(
            entry is not null && TourTalkReadHelpers.IsVisibleToViewer(entry, viewer.RosterRowId) ? entry : null);
    }
}
