using MediatR;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;

public sealed record GetRouteRevisionQuery(Guid RouteId, Guid? RevisionId, bool IncludeHistory) : IRequest<RouteRevisionView>;
