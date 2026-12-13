using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Tải bản chỉnh (ADR-0092 decision 4): the next version of the same area, from a ROBOT_SCAN or EDITED version.</summary>
public sealed record UploadEditedMapPackageCommand(Guid ActorUserId, Guid SourceMapVersionId, Guid RequestId, byte[] PackageBytes)
    : IPoiMutationCommand<MapVersionView>;

public sealed class UploadEditedMapPackageCommandValidator : AbstractValidator<UploadEditedMapPackageCommand>
{
    public UploadEditedMapPackageCommandValidator()
    {
        RuleFor(c => c.SourceMapVersionId).NotEmpty();
        RuleFor(c => c.RequestId).NotEmpty();
        RuleFor(c => c.PackageBytes).NotEmpty().Must(bytes => bytes.Length <= MapPackageValidator.MaxPackageBytes)
            .WithMessage($"Map package must not exceed {MapPackageValidator.MaxPackageBytes} bytes.");
    }
}

/// <summary>
/// Goes through its own endpoint, not POST technical/map-versions, so the area always comes from the source version and
/// an edit can never land in another area. The package duplicate rules are the usual ones.
/// </summary>
public sealed class UploadEditedMapPackageCommandHandler(IMapVersionRepository repository, IMapPoiRequestLock requestLock,
    TimeProvider clock) : IRequestHandler<UploadEditedMapPackageCommand, MapVersionView>
{
    public const string NotEditableCode = "MAP_SOURCE_NOT_EDITABLE";

    public async Task<MapVersionView> Handle(UploadEditedMapPackageCommand command, CancellationToken ct)
    {
        var extracted = MapPackageStamp.ExtractAndStrip(command.PackageBytes);
        var package = MapPackageValidator.Validate(extracted.CleanPackageBytes);
        var source = await repository.FindMapVersionAsync(command.SourceMapVersionId, includePackage: false, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản bản đồ.", "MAP_VERSION_NOT_FOUND");
        if (!MapVersionSources.AcceptsEditedPackage(source.Source))
            throw new ConflictException("Chỉ phiên bản do robot quét hoặc bản chỉnh mới nhận bản chỉnh. Gói tải tay thì tải gói mới ở Tải gói lên.", NotEditableCode);
        if (!string.IsNullOrWhiteSpace(extracted.AreaKey) &&
            !string.Equals(extracted.AreaKey, source.AreaKey, StringComparison.OrdinalIgnoreCase))
        {
            var sourceArea = await repository.GetAreaAsync(extracted.AreaKey, ct);
            var targetArea = await repository.GetAreaAsync(source.AreaKey, ct);
            throw new ConflictException(
                $"Gói này tải xuống từ khu vực {sourceArea?.DisplayName ?? extracted.AreaKey}, không tải lên {targetArea?.DisplayName ?? source.AreaKey} được.",
                CreateMapVersionCommandHandler.PackageFromOtherAreaCode);
        }
        var requestHash = RequestPayloadHash.Compute(new
        {
            source.AreaKey, SourceMapVersionId = source.Id, Sha256 = Convert.ToHexString(package.Sha256)
        });

        await requestLock.LockRequestAsync(command.ActorUserId, command.RequestId, "map-upload", ct);
        if (await repository.FindMapUploadRequestAsync(command.ActorUserId, command.RequestId, ct) is { } prior)
        {
            MapPoiRequestIdempotency.EnsureSameRequest(prior.RequestHash, requestHash);
            return MapPoiReadModelMapper.ToMapView(prior, prior.AreaKeyNavigation.DisplayName);
        }

        var area = await repository.LockAreaAsync(source.AreaKey, ct)
            ?? throw new NotFoundException("Không tìm thấy khu vực bản đồ.", "MAP_AREA_NOT_FOUND");
        await MapVersionCreator.EnsureNotDuplicateAsync(repository, area, package.Sha256, ct);
        var now = clock.GetUtcNow();
        var version = await MapVersionCreator.CreateAsync(repository, area, package, extracted.CleanPackageBytes, requestHash,
            command.ActorUserId, command.RequestId, now,
            new MapVersionOrigin(MapVersionSources.Edited, SourceMapVersionId: source.Id), "MAP_VERSION_EDITED_UPLOADED", ct);
        var replacement = await UncheckedMapVersionReplacer.ApplyAsync(
            repository, area, version, command.ActorUserId, now, ct);
        return MapPoiReadModelMapper.ToMapView(version, area.DisplayName) with
        {
            SourceVersionNumber = source.VersionNumber,
            ReplacedVersionNumber = replacement?.ReplacedVersionNumber,
            ReassignedRobotId = replacement?.RobotId,
            ReassignedRobotCode = replacement?.RobotCode
        };
    }
}
