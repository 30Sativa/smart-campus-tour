namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiImportPreviewFile(
    string FileName, string FileSha256, string? PoiId, string? Name, decimal? X, decimal? Y, decimal? Yaw,
    bool? Verified, string? Action, string? ErrorCode, string? ErrorMessage);
