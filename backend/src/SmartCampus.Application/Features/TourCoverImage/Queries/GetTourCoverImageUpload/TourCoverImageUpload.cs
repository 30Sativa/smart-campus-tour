using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.TourCoverImage;

/// <summary>
/// What the Staff page needs to send a Tour's cover image straight to Cloudinary: POST the file with every field of
/// <see cref="Fields"/> to <see cref="UploadUrl"/>. The image never passes through the API.
/// </summary>
public sealed record TourCoverImageUpload(string UploadUrl, IReadOnlyDictionary<string, string> Fields, long MaxBytes);
