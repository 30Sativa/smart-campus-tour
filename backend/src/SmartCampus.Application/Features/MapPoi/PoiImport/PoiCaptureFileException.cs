namespace SmartCampus.Application.Features.MapPoi.PoiImport;

public sealed class PoiCaptureFileException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
