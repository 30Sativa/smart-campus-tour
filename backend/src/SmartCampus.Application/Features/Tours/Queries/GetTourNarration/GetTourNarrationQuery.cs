using MediatR;
using SmartCampus.Application.Features.Tours.Narration;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourNarration;

/// <summary>ADR-0067: each stop's narration in the Tour and the newest approved one, and whether Staff may refresh now.</summary>
public sealed record GetTourNarrationQuery(Guid Id) : IRequest<TourNarrationStatus>;
