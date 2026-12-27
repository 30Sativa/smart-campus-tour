using MediatR;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;

public sealed record ListMapAreasQuery : IRequest<IReadOnlyList<MapAreaOption>>;
