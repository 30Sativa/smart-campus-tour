using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetPoiHistory;

public sealed record GetPoiHistoryQuery(Guid Id) : IRequest<PoiHistoryView>;
