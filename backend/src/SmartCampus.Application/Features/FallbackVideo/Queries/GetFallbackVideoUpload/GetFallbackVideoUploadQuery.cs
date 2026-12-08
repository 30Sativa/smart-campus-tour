using MediatR;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FallbackVideo;

/// <summary>Signs one upload under a fresh public ID, so a stored or snapshotted reference is never overwritten.</summary>
public sealed record GetFallbackVideoUploadQuery : IRequest<FallbackVideoUpload>;
