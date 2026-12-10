namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiImportResult(
    Guid RequestId, Guid MapVersionId, IReadOnlyList<Guid> CreatedProposalIds,
    IReadOnlyList<Guid> UpdatedProposalIds, IReadOnlyList<PoiImportedFile> Files);
