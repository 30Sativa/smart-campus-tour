namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record PoiVerificationView(
    Guid Id, Guid ProposalId, Guid ProposalRevisionId, int RevisionNumber, Guid MapVersionId,
    string MapKey, string RobotCode, string NavigationFingerprint, string ResultCode,
    bool? Reached, bool? Stopped, bool? LocalizationPassed, bool? CameraPresetConfirmed,
    string? Reason, string EvidenceNote, Guid CheckedByUserId, DateTimeOffset CheckedAt,
    string VerificationMethod, string? SourceFileSha256, IReadOnlyList<string>? EvidencePhotoUrls = null);
