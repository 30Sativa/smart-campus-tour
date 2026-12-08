using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record GetMapPackageQuery(Guid Id, string? RequestingRobotCode = null) : IRequest<MapPackageDownload>;
public sealed record MapPackageDownload(string FileName, byte[] Bytes, string Sha256);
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
        return new(map.PackageFileName, map.PackageBytes,
            Convert.ToHexString(map.PackageSha256).ToLowerInvariant());
    }
}
