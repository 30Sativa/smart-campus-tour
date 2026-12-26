using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapModelUpload;

public sealed class GetMapModelUploadQueryHandler(IMapVersionRepository maps, CloudinarySettings settings, TimeProvider clock)
    : IRequestHandler<GetMapModelUploadQuery, MapModelUploadTicket>
{
    public async Task<MapModelUploadTicket> Handle(GetMapModelUploadQuery request, CancellationToken cancellationToken)
    {
        var map = await maps.FindMapVersionAsync(request.MapVersionId, includePackage: false, cancellationToken)
            ?? throw new NotFoundException("Map version", request.MapVersionId);
        if (map.RetiredAt is not null)
            throw new ConflictException(MapRetirement.RetiredMessage, MapRetirement.RetiredCode);
        if (!settings.Enabled)
            throw new ServiceUnavailableException("Máy chủ chưa cấu hình Cloudinary nên chưa tải được mô hình 3D.", MapModelCodes.UploadUnavailable);
        var publicId = MapVersionModels.PublicIdFor(Guid.NewGuid());
        return new MapModelUploadTicket(
            $"https://api.cloudinary.com/v1_1/{settings.CloudName}/image/upload",
            MapVersionModels.UploadFields(settings, publicId, clock.GetUtcNow()),
            MapVersionModels.StoredUrl(settings.CloudName!, publicId),
            MapVersionModels.MaxBytes,
            MapVersionModels.BudgetBytes);
    }
}
