using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.TourCoverImage;

public sealed record GetTourCoverImageUploadQuery(Guid TourId) : IRequest<TourCoverImageUpload>;
