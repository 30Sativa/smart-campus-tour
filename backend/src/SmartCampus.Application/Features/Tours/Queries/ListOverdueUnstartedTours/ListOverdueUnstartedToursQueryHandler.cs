using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;

namespace SmartCampus.Application.Features.Tours.Queries.ListOverdueUnstartedTours;

public sealed class ListOverdueUnstartedToursQueryHandler(ITourManagementRepository repository, FleetCommandSettings settings, TimeProvider clock)
    : IRequestHandler<ListOverdueUnstartedToursQuery, IReadOnlyList<Guid>>
{
    public Task<IReadOnlyList<Guid>> Handle(ListOverdueUnstartedToursQuery query, CancellationToken ct) =>
        repository.ListOverdueUnstartedTourIdsAsync(clock.GetUtcNow(), settings.StartLateLimit, ct);
}
