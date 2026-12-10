using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Where a new map version comes from (ADR-0092); UPLOAD has no detail.</summary>
public sealed record MapVersionOrigin(string Source, Guid? SourceMapVersionId = null, Guid? ScannedByRobotId = null,
    DateTimeOffset? ScanStartedAt = null, DateTimeOffset? ScanEndedAt = null)
{
    public static readonly MapVersionOrigin Upload = new(MapVersionSources.Upload);
}

/// <summary>
/// The next version of an area from a validated package, shared by the manual upload, the robot scan and the edited
/// package (ADR-0040, ADR-0092). The caller holds the area lock (<see cref="IMapVersionRepository.LockAreaAsync"/>).
/// The package duplicate rules are the same for every source.
/// </summary>
public static class MapVersionCreator
{
    public const string DuplicateCode = "MAP_PACKAGE_DUPLICATE";

    public static async Task EnsureNotDuplicateAsync(IMapVersionRepository repository, MapArea area, byte[] sha256,
        CancellationToken ct)
    {
        if (await repository.FindVersionNumberByPackageAsync(area.AreaKey, sha256, ct) is { } duplicate)
            throw new ConflictException($"Gói này đã được tải lên ở {area.DisplayName} · v{duplicate}.", DuplicateCode);
        if (await repository.FindActiveVersionByPackageAsync(sha256, excludeMapVersionId: null, ct) is { } activeElsewhere &&
            !string.Equals(activeElsewhere.AreaKey, area.AreaKey, StringComparison.OrdinalIgnoreCase))
            throw new ConflictException(
                $"Gói này đang được dùng ở {activeElsewhere.AreaDisplayName} · v{activeElsewhere.VersionNumber}. Ngừng sử dụng phiên bản đó trước nếu muốn tải lên ở khu vực khác.",
                DuplicateCode);
    }

    public static async Task<MapVersion> CreateAsync(IMapVersionRepository repository, MapArea area, ValidatedMapPackage package,
        byte[] packageBytes, byte[] requestHash, Guid uploadedByUserId, Guid requestId, DateTimeOffset now, MapVersionOrigin origin,
        string auditAction, CancellationToken ct)
    {
        var version = await repository.GetNextMapVersionAsync(area.AreaKey, ct);
        var mapKey = $"{area.AreaKey}-v{version}";
        var metadata = package.Metadata;
        var mapVersion = new MapVersion
        {
            Id = Guid.NewGuid(),
            AreaKey = area.AreaKey,
            VersionNumber = version,
            MapKey = mapKey,
            PackageFileName = $"{mapKey}.zip",
            PackageSha256 = package.Sha256,
            RequestHash = requestHash,
            PackageBytes = packageBytes,
            ImageFileName = metadata.ImageFileName,
            ImageWidth = metadata.ImageWidth,
            ImageHeight = metadata.ImageHeight,
            Resolution = metadata.Resolution,
            OriginX = metadata.OriginX,
            OriginY = metadata.OriginY,
            OriginYaw = metadata.OriginYaw,
            Negate = metadata.Negate,
            OccupiedThreshold = metadata.OccupiedThreshold,
            FreeThreshold = metadata.FreeThreshold,
            FrameId = metadata.FrameId,
            ValidationStatus = "VALID",
            UploadedByUserId = uploadedByUserId,
            UploadRequestId = requestId,
            UploadedAt = now,
            Source = origin.Source,
            SourceMapVersionId = origin.SourceMapVersionId,
            ScannedByRobotId = origin.ScannedByRobotId,
            ScanStartedAt = origin.ScanStartedAt,
            ScanEndedAt = origin.ScanEndedAt
        };
        repository.Add(mapVersion);
        repository.AddAuditLog(new AuditLog
        {
            ActorUserId = uploadedByUserId,
            Action = auditAction,
            EntityType = "MapVersion",
            EntityId = mapVersion.Id.ToString("D"),
            ResultCode = "SUCCESS",
            DataJson = JsonSerializer.Serialize(new
            {
                areaKey = area.AreaKey, version, mapVersion.MapKey, sha256 = Convert.ToHexString(package.Sha256).ToLowerInvariant(),
                source = origin.Source, sourceMapVersionId = origin.SourceMapVersionId, scannedByRobotId = origin.ScannedByRobotId
            }),
            OccurredAt = now
        });
        return mapVersion;
    }
}
