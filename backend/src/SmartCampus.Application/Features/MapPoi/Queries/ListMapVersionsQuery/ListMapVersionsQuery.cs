using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ListMapVersionsQuery(string? AreaKey, int Take, bool IncludeRetired = false) : IRequest<IReadOnlyList<MapVersionListItem>>;
