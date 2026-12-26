namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record CreateMapVersionRequest(string AreaKey, string AreaName, Guid RequestId, byte[] PackageBytes,
    bool ConfirmDimensionMismatch = false, bool CreateFirstVersion = false);
