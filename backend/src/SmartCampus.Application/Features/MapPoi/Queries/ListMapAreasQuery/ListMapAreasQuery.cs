using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ListMapAreasQuery : IRequest<IReadOnlyList<MapAreaOption>>;
