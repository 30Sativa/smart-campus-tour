namespace SmartCampus.Application.Features.MapPoi.PoiImport.Models;

public sealed record PoiImportPreview(Guid MapVersionId, string RobotCode, bool CanImport, IReadOnlyList<PoiImportPreviewFile> Files,
    PoiImportRobotReadiness RobotReadiness);
