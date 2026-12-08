namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Body of POST staff/poi-proposals/{id}/retire and /reactivate (ADR-0062).</summary>
public sealed record ChangePoiProposalLifecycleRequest(Guid RequestId, string ExpectedRowVersion);
