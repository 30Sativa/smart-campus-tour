using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.TourCoverImage.Queries.GetTourCoverImageUpload;

public sealed class GetTourCoverImageUploadQueryHandler(CloudinarySettings settings, ITourManagementRepository tours, TimeProvider clock)
    : IRequestHandler<GetTourCoverImageUploadQuery, TourCoverImageUpload>
{
    public const string Unavailable = "TOUR_COVER_IMAGE_UPLOAD_UNAVAILABLE";

    public async Task<TourCoverImageUpload> Handle(GetTourCoverImageUploadQuery query, CancellationToken ct)
    {
        if (!settings.Enabled)
            throw new ServiceUnavailableException("Máy chủ chưa cấu hình Cloudinary nên chưa tải được ảnh Tour.", Unavailable);
        _ = await tours.FindAsync(query.TourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        return new TourCoverImageUpload(
            $"https://api.cloudinary.com/v1_1/{settings.CloudName}/image/upload",
            TourCoverImages.UploadFields(settings, query.TourId, clock.GetUtcNow()),
            TourCoverImages.MaxBytes);
    }
}
