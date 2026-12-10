using SmartCampus.Application.Common.Abstractions.Persistence;
using MediatR;
using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.Application.Features.Routes;

public sealed record ListRouteTestParticipantsQuery() : IRequest<IReadOnlyList<RouteTestParticipantView>>;
