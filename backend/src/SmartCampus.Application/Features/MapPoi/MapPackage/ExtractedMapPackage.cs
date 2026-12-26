namespace SmartCampus.Application.Features.MapPoi.MapPackage;

public sealed record ExtractedMapPackage(byte[] CleanPackageBytes, string? AreaKey, int? FromVersion);
