using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapVersion;

public sealed record GetMapVersionQuery(Guid Id) : IRequest<MapVersionListItem>;
