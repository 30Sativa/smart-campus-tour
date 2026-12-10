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
    public const string PackageFromOtherAreaCode = "PACKAGE_FROM_OTHER_AREA";
    public const string PackageNotFromSystemCode = "PACKAGE_NOT_FROM_SYSTEM";
    public const string PackageDimensionMismatchCode = "PACKAGE_DIMENSION_MISMATCH";

    internal static string AreaNameKey(string name) => name.Trim().Normalize(NormalizationForm.FormC).ToUpperInvariant();

    public async Task<MapVersionView> Handle(CreateMapVersionCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var areaKey = request.AreaKey.Trim();
        var areaName = request.AreaName.Trim();
        var extracted = MapPackageStamp.ExtractAndStrip(request.PackageBytes);
        var package = MapPackageValidator.Validate(extracted.CleanPackageBytes);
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

        if (string.IsNullOrWhiteSpace(extracted.AreaKey))
            throw new ConflictException("Gói không tải xuống từ hệ thống. Khu vực mới thì quét bằng robot.", PackageNotFromSystemCode);

        if (!string.Equals(extracted.AreaKey, areaKey, StringComparison.OrdinalIgnoreCase))
        {
            var sourceArea = await repository.GetAreaAsync(extracted.AreaKey, cancellationToken);
            throw new ConflictException(
                $"Gói này tải xuống từ khu vực {sourceArea?.DisplayName ?? extracted.AreaKey}, không tải lên {areaName} được.",
                PackageFromOtherAreaCode);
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

        // A package uploaded to an area that already has versions is an edit of the version it was stamped from (or its
        // newest one by VersionNumber when the stamped version is missing). Read under the area lock taken above.
        var latest = isNewArea ? null : await repository.FindLatestMapVersionAsync(area!.AreaKey, cancellationToken);
        if (latest is not null && !request.ConfirmDimensionMismatch)
            EnsureMatchingDimensions(package.Metadata, latest);

        var sourceVersion = extracted.FromVersion is { } fromVersionNumber
            ? await repository.FindMapVersionByNumberAsync(area!.AreaKey, fromVersionNumber, cancellationToken) ?? latest
            : latest;
        var origin = sourceVersion is null ? MapVersionOrigin.Upload : new MapVersionOrigin(MapVersionSources.Edited, SourceMapVersionId: sourceVersion.Id);
        var mapVersion = await MapVersionCreator.CreateAsync(repository, area!, package, extracted.CleanPackageBytes, requestHash,
            command.ActorUserId, request.RequestId, timeProvider.GetUtcNow(), origin, "MAP_VERSION_UPLOADED",
            cancellationToken);
        return MapPoiReadModelMapper.ToMapView(mapVersion, areaName) with { SourceVersionNumber = sourceVersion?.VersionNumber };
    }

    private static void EnsureMatchingDimensions(MapPackageMetadata next, MapVersion prev)
    {
        var (newW, newH, newRes, newOx, newOy) = (next.ImageWidth, next.ImageHeight, next.Resolution, next.OriginX, next.OriginY);
        var (prevW, prevH, prevRes, prevOx, prevOy) = (prev.ImageWidth, prev.ImageHeight, prev.Resolution, prev.OriginX, prev.OriginY);

        if (Math.Abs((long)newW - prevW) * 10L > prevW || Math.Abs((long)newH - prevH) * 10L > prevH)
            throw new ConflictException(
                $"Khác kích thước phiên bản trước ({newW}×{newH} so với {prevW}×{prevH}). Đúng khu vực?",
                PackageDimensionMismatchCode);

        if (newRes != prevRes)
            throw new ConflictException(
                $"Khác độ phân giải phiên bản trước ({newRes} m/ô so với {prevRes} m/ô; {newW}×{newH} so với {prevW}×{prevH}). Đúng khu vực?",
                PackageDimensionMismatchCode);

        if (Math.Abs(newOx - prevOx) > prevW * prevRes * 0.10m || Math.Abs(newOy - prevOy) > prevH * prevRes * 0.10m)
            throw new ConflictException(
                $"Khác gốc tọa độ phiên bản trước ({newW}×{newH} so với {prevW}×{prevH}). Đúng khu vực?",
                PackageDimensionMismatchCode);
    }


}
