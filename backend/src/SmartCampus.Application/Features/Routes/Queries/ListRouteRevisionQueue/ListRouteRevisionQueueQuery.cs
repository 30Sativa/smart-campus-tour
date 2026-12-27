using MediatR;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionQueue;

public sealed record ListRouteRevisionQueueQuery() : IRequest<IReadOnlyList<RouteRevisionView>>;
