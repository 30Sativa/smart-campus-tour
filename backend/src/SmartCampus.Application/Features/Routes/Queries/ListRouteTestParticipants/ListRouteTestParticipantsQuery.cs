using MediatR;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteTestParticipants;

public sealed record ListRouteTestParticipantsQuery() : IRequest<IReadOnlyList<RouteTestParticipantView>>;
