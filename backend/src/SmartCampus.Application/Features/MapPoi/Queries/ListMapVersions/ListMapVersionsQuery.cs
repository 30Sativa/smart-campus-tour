using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapVersions;

public sealed record ListMapVersionsQuery(string? AreaKey, int Take, bool IncludeRetired = false) : IRequest<IReadOnlyList<MapVersionListItem>>;
