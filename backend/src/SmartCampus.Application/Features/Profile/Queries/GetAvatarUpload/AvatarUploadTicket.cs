using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.Profile.Queries.GetAvatarUpload;

/// <summary>
/// What the profile page needs to send one new avatar straight to Cloudinary (ADR-0064): POST the file with every field
/// of <see cref="Fields"/> to <see cref="UploadUrl"/>, then save <see cref="StoredUrl"/> with <c>PUT me/avatar</c>.
/// </summary>
public sealed record AvatarUploadTicket(string UploadUrl, IReadOnlyDictionary<string, string> Fields, string StoredUrl, long MaxBytes);
