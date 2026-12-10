using SmartCampus.Application.Common.Models;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class CreateMapVersionCommandHandler(
    IMapVersionRepository repository,
    IMapPoiRequestLock requestLock,
    TimeProvider timeProvider)
    : IRequestHandler<CreateMapVersionCommand, MapVersionView>
{
    public const string AreaNameTakenCode = "MAP_AREA_NAME_TAKEN";

    internal static string AreaNameKey(string name) => name.Trim().Normalize(NormalizationForm.FormC).ToUpperInvariant();

    public async Task<MapVersionView> Handle(CreateMapVersionCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var areaKey = request.AreaKey.Trim();
        var areaName = request.AreaName.Trim();
        var package = MapPackageValidator.Validate(request.PackageBytes);
        var requestHash = RequestPayloadHash.Compute(new
        {
            AreaKey = areaKey,
            AreaName = areaName,
            Sha256 = Convert.ToHexString(package.Sha256)
        });

        await requestLock.LockRequestAsync(command.ActorUserId, request.RequestId, "map-upload", cancellationToken);
        var prior = await repository.FindMapUploadRequestAsync(command.ActorUserId, request.RequestId, cancellationToken);
        if (prior is not null)
        {
            MapPoiRequestIdempotency.EnsureSameRequest(prior.RequestHash, requestHash);
            return MapPoiReadModelMapper.ToMapView(prior, prior.AreaKeyNavigation.DisplayName);
        }

        var area = await repository.LockAreaAsync(areaKey, cancellationToken);
        var isNewArea = area is null;
        if (isNewArea)
        {
            // ADR-0066: a new area cannot reuse an existing area's name (trimmed, any case). Existing duplicates stay.
            await repository.LockNewAreaNamesAsync(cancellationToken);
            var key = AreaNameKey(areaName);
            if ((await repository.ListMapAreasAsync(cancellationToken)).FirstOrDefault(item => AreaNameKey(item.DisplayName) == key) is { } taken)
                throw new ConflictException(
                    $"Đã có khu vực tên {taken.DisplayName} ({taken.AreaKey}). Chọn Khu vực đã có hoặc đặt tên khác.", AreaNameTakenCode);
        }
        else if (!string.Equals(area!.DisplayName, areaName, StringComparison.Ordinal))
        {
            throw new ConflictException("Mã khu vực này đã được dùng với tên khác. Chọn khu vực đã có hoặc dùng mã mới.", "MAP_AREA_NAME_CONFLICT");
        }

        // A new area has no versions yet; the active-elsewhere rule applies to it too (ADR-0040).
        await MapVersionCreator.EnsureNotDuplicateAsync(repository, area ?? new MapArea { AreaKey = areaKey, DisplayName = areaName },
            package.Sha256, cancellationToken);

        if (isNewArea)
        {
            area = new MapArea
            {
                AreaKey = areaKey,
                DisplayName = areaName,
                CreatedByUserId = command.ActorUserId,
                CreatedAt = timeProvider.GetUtcNow()
            };
            repository.Add(area);
        }

        // A package uploaded to an area that already has versions is an edit of its newest one ("Tải lên · chỉnh từ vN"):
        // the highest VersionNumber, retired or not, which is the version the new one follows. Read under the area lock
        // taken above, so two uploads at once each name the version they actually follow.
        var latest = isNewArea ? null : await repository.FindLatestMapVersionAsync(area!.AreaKey, cancellationToken);
        var origin = latest is null ? MapVersionOrigin.Upload : new MapVersionOrigin(MapVersionSources.Edited, SourceMapVersionId: latest.Id);
        var mapVersion = await MapVersionCreator.CreateAsync(repository, area!, package, request.PackageBytes, requestHash,
            command.ActorUserId, request.RequestId, timeProvider.GetUtcNow(), origin, "MAP_VERSION_UPLOADED",
            cancellationToken);
        return MapPoiReadModelMapper.ToMapView(mapVersion, areaName) with { SourceVersionNumber = latest?.VersionNumber };
    }


}
