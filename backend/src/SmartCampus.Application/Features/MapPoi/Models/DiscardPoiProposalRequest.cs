namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record DiscardPoiProposalRequest(int ExpectedRevisionNumber, string ExpectedRowVersion);
