namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record DeletePoiProposalResult(Guid ProposalId, string Name, int DeletedRevisions, int DeletedCheckRuns);
