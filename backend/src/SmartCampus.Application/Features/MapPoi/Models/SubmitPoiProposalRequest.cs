namespace SmartCampus.Application.Features.MapPoi;

public sealed record SubmitPoiProposalRequest(
    Guid RequestId, int ExpectedRevisionNumber, string ExpectedRowVersion);
