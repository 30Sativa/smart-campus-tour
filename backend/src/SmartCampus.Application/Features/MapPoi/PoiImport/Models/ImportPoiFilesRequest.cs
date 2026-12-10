namespace SmartCampus.Application.Features.MapPoi;

public sealed record ImportPoiFilesRequest(
    Guid RequestId, Guid MapVersionId, string RobotCode, string EvidenceNote, IReadOnlyList<PoiImportUpload> Files);
