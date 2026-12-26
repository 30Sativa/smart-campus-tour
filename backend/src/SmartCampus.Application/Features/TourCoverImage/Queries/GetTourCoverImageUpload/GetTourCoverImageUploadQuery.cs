using MediatR;

namespace SmartCampus.Application.Features.TourCoverImage.Queries.GetTourCoverImageUpload;

public sealed record GetTourCoverImageUploadQuery(Guid TourId) : IRequest<TourCoverImageUpload>;
