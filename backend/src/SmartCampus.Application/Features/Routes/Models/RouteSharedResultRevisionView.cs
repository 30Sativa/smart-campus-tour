using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// Another submitted save of the same route with the same path (map, start, end, stop POIs and order, head steps): the
/// newest run on any of them is their applied result (ADR-0023 addendum), so recording one changes them all.
/// </summary>
public sealed record RouteSharedResultRevisionView(Guid RevisionId, int RevisionNumber, DateTimeOffset CreatedAt,
    IReadOnlyList<RouteScheduledTourView> ScheduledTours);
