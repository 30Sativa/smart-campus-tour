namespace SmartCampus.Application.Features.MapPoi.PoiImport.Models;

public sealed record ImportPoiFilesRequest(
    Guid RequestId, Guid MapVersionId, string RobotCode, string EvidenceNote, IReadOnlyList<PoiImportUpload> Files);
