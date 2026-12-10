namespace SmartCampus.Application.Features.MapPoi;

public sealed record CreatePoiRevisionRequest(
    Guid RequestId, int ExpectedCurrentRevision, string ExpectedRowVersion, PoiProposalDraft Draft);
