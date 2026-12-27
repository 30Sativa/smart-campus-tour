using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.TourEngagement.Models;

namespace SmartCampus.Application.Features.TourEngagement.Queries.GetTourEngagement;

/// <summary>The engagement report of one Tour, for Staff (ADR-0071). Read-only, any state.</summary>
public sealed record GetTourEngagementQuery(Guid TourId) : IQuery<TourEngagementView>;
