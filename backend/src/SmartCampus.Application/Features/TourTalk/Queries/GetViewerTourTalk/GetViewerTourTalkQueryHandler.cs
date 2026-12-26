using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetViewerTourTalk;

public sealed class GetViewerTourTalkQueryHandler(
    ITourTalkReader reader,
    IInvitationCodeService codes,
    InvitationSettings settings,
    ITourTalkStore store,
    TimeProvider clock) : IRequestHandler<GetViewerTourTalkQuery, TourTalkFeed>
{
    public async Task<TourTalkFeed> Handle(GetViewerTourTalkQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var viewer = await TourTalkViewerAccess.ResolveAsync(reader, codes, settings, query.TourId, query.SessionToken, now, ct);
        var open = TourTalkWindow.IsOpen(viewer.TourState, viewer.ScheduledStartAt, now);
        var (last, entries) = store.Read(query.TourId, query.Epoch, query.After,
            entry => TourTalkReadHelpers.IsVisibleToViewer(entry, viewer.RosterRowId));
        return new TourTalkFeed(store.Epoch, last, open, open, entries.Select(entry => entry.ForViewer(viewer.RosterRowId)).ToList());
    }
}
