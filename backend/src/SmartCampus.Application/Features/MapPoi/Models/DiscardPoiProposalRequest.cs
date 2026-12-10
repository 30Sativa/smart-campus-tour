namespace SmartCampus.Application.Features.MapPoi;

public sealed record DiscardPoiProposalRequest(int ExpectedRevisionNumber, string ExpectedRowVersion);
