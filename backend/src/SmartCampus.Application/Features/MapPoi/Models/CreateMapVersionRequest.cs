namespace SmartCampus.Application.Features.MapPoi;

public sealed record CreateMapVersionRequest(string AreaKey, string AreaName, Guid RequestId, byte[] PackageBytes,
    bool ConfirmDimensionMismatch = false, bool CreateFirstVersion = false);
