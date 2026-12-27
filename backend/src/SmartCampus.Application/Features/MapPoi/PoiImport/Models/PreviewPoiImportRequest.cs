namespace SmartCampus.Application.Features.MapPoi.PoiImport.Models;

public sealed record PreviewPoiImportRequest(Guid MapVersionId, string RobotCode, IReadOnlyList<PoiImportUpload> Files);
