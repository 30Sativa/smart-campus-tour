using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.MapPackage;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;

public sealed class GetMapPackageQueryHandler(IMapVersionRepository repository)
    : IRequestHandler<GetMapPackageQuery, MapPackageDownload>
{
    public async Task<MapPackageDownload> Handle(GetMapPackageQuery query, CancellationToken ct)
    {
        if (query.RequestingRobotCode is not null)
        {
            var robot = await repository.FindPhysicalRobotAsync(query.RequestingRobotCode, ct);
            if (robot is null || robot.AssignedMapVersionId != query.Id)
                throw new ForbiddenException("Robot chỉ được tải gói bản đồ đang gán cho mình.");
        }
        var map = await repository.FindMapVersionAsync(query.Id, true, ct)
            ?? throw new NotFoundException("Map version", query.Id);
        var bytes = query.RequestingRobotCode is not null
            ? map.PackageBytes
            : MapPackageStamp.Stamp(map.PackageBytes, map.AreaKey, map.VersionNumber);
        return new(map.PackageFileName, bytes,
            Convert.ToHexString(map.PackageSha256).ToLowerInvariant());
    }
}
