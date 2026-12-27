namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record VerifyPoiProposalRequest(
    Guid RequestId, int ExpectedRevisionNumber, string ExpectedRowVersion, string RobotCode,
    string ResultCode, bool Reached, bool Stopped, bool LocalizationPassed,
    bool CameraPresetConfirmed, string? Reason, string EvidenceNote,
    // ADR-0078: 0-5 photos this checker uploaded with POST api/technical/evidence-photo-upload.
    IReadOnlyList<string>? EvidencePhotoUrls = null);
