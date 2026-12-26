using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;

public sealed class ListMapAreasQueryHandler(IMapVersionRepository repository)
    : IRequestHandler<ListMapAreasQuery, IReadOnlyList<MapAreaOption>>
{
    public async Task<IReadOnlyList<MapAreaOption>> Handle(ListMapAreasQuery query, CancellationToken ct) =>
        await repository.ListMapAreaOptionsAsync(ct);
}
