using MediatR;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiScheduledTours;

/// <summary>
/// The SCHEDULED and READY Tours that stop at this POI, so Staff sees them before retiring it (ADR-0062). Read-only:
/// retiring changes none of them.
/// </summary>
public sealed record ListPoiScheduledToursQuery(Guid ProposalId) : IRequest<IReadOnlyList<RouteScheduledTourView>>;
