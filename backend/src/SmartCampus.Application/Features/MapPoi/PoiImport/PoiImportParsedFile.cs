namespace SmartCampus.Application.Features.MapPoi.PoiImport;

internal sealed record PoiImportParsedFile(PoiImportSource Source, byte[] Sha256, PoiCaptureFile? Capture, string? ErrorCode, string? ErrorMessage);
