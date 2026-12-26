using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.GetRoute;

public sealed record GetRouteQuery(Guid Id) : IQuery<RouteDetails>;
