namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record SubmitPoiProposalRequest(
    Guid RequestId, int ExpectedRevisionNumber, string ExpectedRowVersion);
