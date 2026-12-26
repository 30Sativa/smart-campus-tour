using MediatR;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FallbackVideo.Queries.GetFallbackVideoUpload;

public sealed class GetFallbackVideoUploadQueryHandler(CloudinarySettings settings, TimeProvider clock)
    : IRequestHandler<GetFallbackVideoUploadQuery, FallbackVideoUpload>
{
    public const string Unavailable = "FALLBACK_VIDEO_UPLOAD_UNAVAILABLE";

    public Task<FallbackVideoUpload> Handle(GetFallbackVideoUploadQuery query, CancellationToken ct)
    {
        if (!settings.Enabled)
            throw new ServiceUnavailableException("Máy chủ chưa cấu hình Cloudinary nên chưa tải được video dự phòng.", Unavailable);
        var publicId = FallbackVideoAssets.PublicIdFor(Guid.NewGuid());
        return Task.FromResult(new FallbackVideoUpload(
            $"https://api.cloudinary.com/v1_1/{settings.CloudName}/video/upload",
            FallbackVideoAssets.UploadFields(settings, publicId, clock.GetUtcNow()),
            FallbackVideoAssets.StoredUrl(settings.CloudName!, publicId),
            FallbackVideoAssets.MaxBytes));
    }
}
