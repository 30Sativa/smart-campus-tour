using MediatR;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FallbackVideo;

/// <summary>
/// What the Staff page needs to send one new fallback video straight to Cloudinary (ADR-0063): POST the file with every
/// field of <see cref="Fields"/> to <see cref="UploadUrl"/>, then save <see cref="StoredUrl"/> as the Tour's
/// <c>fallbackVideoUrl</c>. The video never passes through the API.
/// </summary>
public sealed record FallbackVideoUpload(string UploadUrl, IReadOnlyDictionary<string, string> Fields, string StoredUrl, long MaxBytes);
