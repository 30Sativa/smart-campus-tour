using MediatR;

namespace SmartCampus.Application.Features.FallbackVideo.Queries.GetFallbackVideoUpload;

/// <summary>Signs one upload under a fresh public ID, so a stored or snapshotted reference is never overwritten.</summary>
public sealed record GetFallbackVideoUploadQuery : IRequest<FallbackVideoUpload>;
