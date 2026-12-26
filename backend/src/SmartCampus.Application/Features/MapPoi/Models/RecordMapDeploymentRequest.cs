namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record RecordMapDeploymentRequest(
    Guid RequestId, string RobotCode, string PackageSha256,
    bool LocalizationPassed, string EvidenceNote,
    // ADR-0078: 0-5 photos this checker uploaded with POST api/technical/evidence-photo-upload.
    IReadOnlyList<string>? EvidencePhotoUrls = null);
