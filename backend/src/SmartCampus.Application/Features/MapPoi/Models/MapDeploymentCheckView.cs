namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapDeploymentCheckView(
    Guid Id, Guid MapVersionId, string RobotCode, string PackageSha256,
    bool LocalizationPassed, bool DisplayPassed, bool Passed, string EvidenceNote,
    Guid CheckedByUserId, DateTimeOffset CheckedAt, IReadOnlyList<string>? EvidencePhotoUrls = null);
