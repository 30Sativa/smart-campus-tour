using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiRevisionView(
    Guid Id, int RevisionNumber, Guid MapVersionId, string MapKey, string Name, string Purpose,
    string? Description, decimal X, decimal Y, decimal Yaw, string CameraPreset,
    string NavigationFingerprint, Guid CreatedByUserId, DateTimeOffset CreatedAt,
    bool IsSubmitted, DateTimeOffset? SubmittedAt, string NavigationStatus,
    Guid? VerificationSourceRevisionId, string? VerificationMethod = null,
    // Submitted, no result recorded on this revision itself, and the effective result for its fingerprint is not PASS:
    // the Technical verification queue holds it. NavigationStatus still reads the effective result (FAIL after a
    // same-pose resubmission), so Staff screens read "waiting" from this flag.
    bool AwaitingResult = false,
    // The effective FAIL for this fingerprint when an older revision recorded it; null otherwise.
    PoiPreviousResultView? PreviousResult = null);
