namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record CreatePoiRevisionRequest(
    Guid RequestId, int ExpectedCurrentRevision, string ExpectedRowVersion, PoiProposalDraft Draft);
