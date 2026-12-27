using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapDeploymentChecks;

public sealed class ListMapDeploymentChecksQueryHandler(IMapVersionRepository repository)
    : IRequestHandler<ListMapDeploymentChecksQuery, IReadOnlyList<MapDeploymentCheckView>>
{
    public async Task<IReadOnlyList<MapDeploymentCheckView>> Handle(ListMapDeploymentChecksQuery query, CancellationToken ct)
    {
        if (await repository.FindMapVersionAsync(query.MapVersionId, false, ct) is null)
            throw new NotFoundException("Map version", query.MapVersionId);
        return (await repository.ListDeploymentChecksAsync(query.MapVersionId, ct)).Select(MapPoiReadModelMapper.ToDeploymentView).ToArray();
    }
}
