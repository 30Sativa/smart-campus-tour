using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Queries.ListToursWithExpirableDecisions;

public sealed class ListToursWithExpirableDecisionsQueryHandler(ITourManagementRepository repository, TimeProvider clock)
    : IRequestHandler<ListToursWithExpirableDecisionsQuery, IReadOnlyList<Guid>>
{
    public Task<IReadOnlyList<Guid>> Handle(ListToursWithExpirableDecisionsQuery query, CancellationToken ct) =>
        repository.ListToursWithExpirableDecisionsAsync(clock.GetUtcNow(), ct);
}
