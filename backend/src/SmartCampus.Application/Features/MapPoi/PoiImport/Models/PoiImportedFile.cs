namespace SmartCampus.Application.Features.MapPoi.PoiImport.Models;

public sealed record PoiImportedFile(
    string FileName, string PoiId, string Action, bool Verified, Guid ProposalId, Guid ProposalRevisionId);
