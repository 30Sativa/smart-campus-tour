using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiVerificationQueue;

public sealed record ListPoiVerificationQueueQuery(Guid? MapVersionId) : IRequest<IReadOnlyList<PoiVerificationQueueItem>>;
