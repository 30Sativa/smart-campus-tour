using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Features.Tours.Commands.AutoAdvanceTour;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.ListAutoAdvanceDue;

public sealed class ListAutoAdvanceDueQueryHandler(ITourManagementRepository repository, ITourAutoAdvanceStore store, TimeProvider clock)
    : IRequestHandler<ListAutoAdvanceDueQuery, IReadOnlyList<Guid>>
{
    public async Task<IReadOnlyList<Guid>> Handle(ListAutoAdvanceDueQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var due = new List<Guid>();
        foreach (var id in store.EnabledTours())
        {
            var tour = await repository.FindAsync(id, ct);
            if (tour is null || tour.State is TourRuntime.Completed or TourRuntime.Cancelled) store.Set(id, false);
            else if (AutoAdvanceTourCommandHandler.IsDue(tour, now)) due.Add(id);
        }
        return due;
    }
}
