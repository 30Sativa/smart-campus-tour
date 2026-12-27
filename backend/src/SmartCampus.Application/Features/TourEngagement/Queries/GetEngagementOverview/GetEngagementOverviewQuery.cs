using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.TourEngagement.Models;

namespace SmartCampus.Application.Features.TourEngagement.Queries.GetEngagementOverview;

/// <summary>Every ended Tour that started in [<see cref="From"/>, <see cref="To"/>), aggregated per POI (ADR-0071).</summary>
public sealed record GetEngagementOverviewQuery(DateTimeOffset From, DateTimeOffset To,
    Guid? RouteId = null, string? Outcome = null) : IQuery<EngagementOverviewView>;
