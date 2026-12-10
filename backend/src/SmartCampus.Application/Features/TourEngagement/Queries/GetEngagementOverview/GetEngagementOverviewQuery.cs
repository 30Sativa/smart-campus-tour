using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourEngagement.Queries;

/// <summary>Every ended Tour that started in [<see cref="From"/>, <see cref="To"/>), aggregated per POI (ADR-0071).</summary>
public sealed record GetEngagementOverviewQuery(DateTimeOffset From, DateTimeOffset To,
    Guid? RouteId = null, string? Outcome = null) : IQuery<EngagementOverviewView>;
