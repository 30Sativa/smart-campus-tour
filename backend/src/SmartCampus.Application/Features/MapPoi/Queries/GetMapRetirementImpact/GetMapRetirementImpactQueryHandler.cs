using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapRetirementImpact;

public sealed class GetMapRetirementImpactQueryHandler(IMapVersionRepository repository)
    : IRequestHandler<GetMapRetirementImpactQuery, MapRetirementImpact>
{
    public async Task<MapRetirementImpact> Handle(GetMapRetirementImpactQuery query, CancellationToken cancellationToken)
    {
        if (await repository.FindMapVersionAsync(query.MapVersionId, includePackage: false, cancellationToken) is null)
            throw new NotFoundException("Map version", query.MapVersionId);
        return await repository.GetMapRetirementImpactAsync(query.MapVersionId, cancellationToken);
    }
}
