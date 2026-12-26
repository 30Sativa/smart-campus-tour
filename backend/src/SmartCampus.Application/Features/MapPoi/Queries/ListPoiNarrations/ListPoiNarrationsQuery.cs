using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiNarrations;

/// <summary>Every narration version of one POI, newest first (ADR-0060). Discarded POIs stay readable.</summary>
public sealed record ListPoiNarrationsQuery(Guid ProposalId) : IRequest<IReadOnlyList<PoiNarrationRevisionView>>;
