namespace SmartCampus.Application.Features.MapPoi;

public sealed record CreateMapVersionRequest(string AreaKey, string AreaName, Guid RequestId, byte[] PackageBytes);

public sealed record RecordMapDeploymentRequest(
    Guid RequestId, string RobotCode, string PackageSha256,
    bool LocalizationPassed, bool DisplayPassed, string EvidenceNote,
    // ADR-0078: 0-5 photos this checker uploaded with POST api/technical/evidence-photo-upload.
    IReadOnlyList<string>? EvidencePhotoUrls = null);

public sealed record PoiProposalDraft(
    Guid MapVersionId, string Name, string Purpose, string? Description,
    decimal X, decimal Y, decimal Yaw, string CameraPreset);

/// <summary>Narration: the POI's first narration draft, saved with it (ADR-0079); required.</summary>
public sealed record CreatePoiProposalRequest(Guid RequestId, PoiProposalDraft Draft, PoiNarrationDraft? Narration = null);

/// <summary>The narration written in the POI create form (ADR-0079). FallbackVideoUrl is accepted and ignored, as on
/// <see cref="SavePoiNarrationDraftRequest"/>.</summary>
public sealed record PoiNarrationDraft(string NarrationText, string? FallbackVideoUrl = null);

public sealed record CreatePoiRevisionRequest(
    Guid RequestId, int ExpectedCurrentRevision, string ExpectedRowVersion, PoiProposalDraft Draft);

public sealed record SubmitPoiProposalRequest(
    Guid RequestId, int ExpectedRevisionNumber, string ExpectedRowVersion);

public sealed record DiscardPoiProposalRequest(int ExpectedRevisionNumber, string ExpectedRowVersion);

/// <summary>Body of POST staff/poi-proposals/{id}/retire and /reactivate (ADR-0062).</summary>
public sealed record ChangePoiProposalLifecycleRequest(Guid RequestId, string ExpectedRowVersion);

/// <summary>Creates the POI narration draft when there is none (ExpectedRowVersion absent) or edits it (ADR-0060).</summary>
public sealed record SavePoiNarrationDraftRequest(
    Guid RequestId, string? ExpectedRowVersion, string NarrationText, string? FallbackVideoUrl);

/// <summary>Approves or discards one narration draft (ADR-0060).</summary>
public sealed record ChangePoiNarrationRequest(Guid RequestId, string ExpectedRowVersion);

public sealed record VerifyPoiProposalRequest(
    Guid RequestId, int ExpectedRevisionNumber, string ExpectedRowVersion, string RobotCode,
    string ResultCode, bool Reached, bool Stopped, bool LocalizationPassed,
    bool CameraPresetConfirmed, string? Reason, string EvidenceNote,
    // ADR-0078: 0-5 photos this checker uploaded with POST api/technical/evidence-photo-upload.
    IReadOnlyList<string>? EvidencePhotoUrls = null);
public sealed record RetireMapVersionRequest(string Reason, string ExpectedRowVersion);
public sealed record ReopenMapVersionRequest(string? ExpectedRowVersion);
