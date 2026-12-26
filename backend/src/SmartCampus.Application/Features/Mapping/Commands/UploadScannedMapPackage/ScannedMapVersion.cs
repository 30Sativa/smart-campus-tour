namespace SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;

public sealed record ScannedMapVersion(Guid MapVersionId, string Sha256, string AreaKey, int VersionNumber,
    int? ReplacedVersionNumber = null, string? ReassignedRobotCode = null);
