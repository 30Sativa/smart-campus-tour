using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourEngagement.Queries;

public sealed class GetEngagementOverviewQueryHandler(ITourEngagementReader reader, TimeProvider clock)
    : IRequestHandler<GetEngagementOverviewQuery, EngagementOverviewView>
{
    /// <summary>The most Tours one report reads; a busier period is reported as truncated.</summary>
    public const int MaxTours = 300;

    public async Task<EngagementOverviewView> Handle(GetEngagementOverviewQuery query, CancellationToken ct)
    {
        var outcome = string.IsNullOrWhiteSpace(query.Outcome) ? null : query.Outcome.Trim().ToUpperInvariant();
        var tours = await reader.ListEndedAsync(query.From, query.To, MaxTours + 1, query.RouteId, outcome, ct);
        var truncated = tours.Count > MaxTours;
        // Cancelled-before-start tours are only included in the unfiltered period summary (not when filtering to COMPLETED/ENDED_EARLY).
        var cancelledBeforeStart = outcome is null
            ? await reader.CountCancelledBeforeStartAsync(query.From, query.To, query.RouteId, ct)
            : 0;
        var routes = await reader.ListPeriodRoutesAsync(query.From, query.To, ct);
        return TourEngagementCalculator.Overview(truncated ? tours.Take(MaxTours).ToList() : tours, query.From, query.To, truncated,
            clock.GetUtcNow(), cancelledBeforeStart, routes, outcomeFiltered: outcome is not null);
    }
}
