using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetStaffTourTalk;

public sealed class GetStaffTourTalkQueryHandler(ITourTalkReader reader, ITourTalkStore store, TimeProvider clock)
    : IRequestHandler<GetStaffTourTalkQuery, TourTalkFeed>
{
    public async Task<TourTalkFeed> Handle(GetStaffTourTalkQuery query, CancellationToken ct)
    {
        var tour = await reader.GetTourAsync(query.TourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        var open = TourTalkWindow.IsOpen(tour.State, tour.ScheduledStartAt, clock.GetUtcNow());
        var (last, entries) = store.Read(tour.TourId, query.Epoch, query.After, _ => true);
        return new TourTalkFeed(store.Epoch, last, open, open && tour.OperatorUserId == query.Actor,
            entries.Select(entry => entry.ForStaff()).ToList());
    }
}
