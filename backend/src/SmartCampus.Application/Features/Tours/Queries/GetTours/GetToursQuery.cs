using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Queries.GetTours;

public sealed record GetToursQuery(TourListRequest Request) : IQuery<PagedResult<TourSummary>>;
