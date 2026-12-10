using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public sealed record TourVotingRoute(Tour Tour, RouteRevision Revision, IReadOnlyList<RouteRevisionStop> Stops);
