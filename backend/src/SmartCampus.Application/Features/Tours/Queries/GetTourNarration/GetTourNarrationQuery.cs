using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourNarration;

/// <summary>ADR-0067: each stop's narration in the Tour and the newest approved one, and whether Staff may refresh now.</summary>
public sealed record GetTourNarrationQuery(Guid Id) : IRequest<TourNarrationStatus>;
