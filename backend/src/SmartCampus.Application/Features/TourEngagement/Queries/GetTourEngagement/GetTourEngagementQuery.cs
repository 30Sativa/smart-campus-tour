using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourEngagement.Queries;

/// <summary>The engagement report of one Tour, for Staff (ADR-0071). Read-only, any state.</summary>
public sealed record GetTourEngagementQuery(Guid TourId) : IQuery<TourEngagementView>;
