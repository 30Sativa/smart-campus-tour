namespace SmartCampus.Application.Features.MapPoi.PoiImport;

public sealed record PoiImportSource(string FileName, byte[] Content, bool TooLarge);
