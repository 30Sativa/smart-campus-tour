using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Every narration version of one POI, newest first (ADR-0060). Discarded POIs stay readable.</summary>
public sealed record ListPoiNarrationsQuery(Guid ProposalId) : IRequest<IReadOnlyList<PoiNarrationRevisionView>>;
