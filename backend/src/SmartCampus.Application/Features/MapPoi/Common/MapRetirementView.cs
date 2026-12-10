using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

internal static class MapRetirementView
{
    /// <summary>Reads the version again after the column update, which bypasses the change tracker.</summary>
    public static async Task<MapVersionView> LoadAsync(IMapVersionRepository repository, Guid mapVersionId, CancellationToken cancellationToken)
    {
        var map = await repository.FindMapVersionAsync(mapVersionId, includePackage: false, cancellationToken)
            ?? throw new NotFoundException("Map version", mapVersionId);
        return MapPoiReadModelMapper.ToMapView(map, map.AreaKeyNavigation.DisplayName);
    }
}
