namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>The current position of a POI on one map version (ADR-0084).</summary>
public sealed record PoiPosition(Guid ProposalId, string Name, decimal X, decimal Y);
