namespace SmartCampus.Application.Features.MapPoi;

public sealed record PreviewPoiImportRequest(Guid MapVersionId, string RobotCode, IReadOnlyList<PoiImportUpload> Files);
