using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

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
