using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Queries.ListRunningTours;

public sealed class ListRunningToursQueryHandler(ITourManagementRepository repository) : IRequestHandler<ListRunningToursQuery, IReadOnlyList<Guid>>
{
    public Task<IReadOnlyList<Guid>> Handle(ListRunningToursQuery query, CancellationToken ct) => repository.ListRunningTourIdsAsync(ct);
}
