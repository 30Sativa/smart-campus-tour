using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// Shared helper that records a passing <see cref="PoiVerificationRecord"/> and its audit log so both
/// <c>ROBOT_RUN</c> camera confirmation and legacy verification paths share one writer.
/// </summary>
public static class PoiRevisionPassRecorder
{
    public static PoiVerificationRecord RecordPass(
        IPoiVerificationRepository verificationRepository,
        PoiProposalRevision revision,
        Robot robot,
        Guid actorUserId,
        Guid requestId,
        byte[] requestHash,
        string verificationMethod,
        string evidenceNote,
        string? evidencePhotoUrlsJson,
        bool? reached,
        bool? stopped,
        bool? localizationPassed,
        bool? cameraPresetConfirmed,
        DateTimeOffset now,
        int evidencePhotoCount = 0)
    {
        var record = new PoiVerificationRecord
        {
            Id = Guid.NewGuid(),
            ProposalRevisionId = revision.Id,
            MapVersionId = revision.MapVersionId,
            RobotId = robot.Id,
            NavigationFingerprint = revision.NavigationFingerprint,
            ResultCode = "PASS",
            Reached = reached,
            Stopped = stopped,
            LocalizationPassed = localizationPassed,
            CameraPresetConfirmed = cameraPresetConfirmed,
            Reason = null,
            EvidenceNote = evidenceNote,
            EvidencePhotoUrlsJson = evidencePhotoUrlsJson,
            CheckedByUserId = actorUserId,
            RequestId = requestId,
            RequestHash = requestHash,
            CheckedAt = now,
            VerificationMethod = verificationMethod
        };
        verificationRepository.Add(record);
        verificationRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId,
            RobotId = robot.Id,
            Action = "POI_TECHNICAL_VERIFIED",
            EntityType = "PoiProposalRevision",
            EntityId = revision.Id.ToString("D"),
            ResultCode = "PASS",
            DataJson = JsonSerializer.Serialize(new
            {
                revision.ProposalId,
                revision.RevisionNumber,
                revision.MapVersionId,
                verificationMethod,
                reached,
                stopped,
                localizationPassed,
                cameraPresetConfirmed,
                evidencePhotoCount
            }),
            OccurredAt = now
        });
        return record;
    }
}
