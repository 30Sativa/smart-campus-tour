using System.Globalization;
using System.Security.Cryptography;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>The current position of a POI on one map version (ADR-0084).</summary>
public sealed record PoiPosition(Guid ProposalId, string Name, decimal X, decimal Y);

internal static class PoiProposalRules
{
    public static void ValidatePosition(MapVersion map, PoiProposalDraft draft)
    {
        EnsurePersistedPrecision(draft);
        var package = MapPackageValidator.Validate(map.PackageBytes);
        MapPackageValidator.EnsureFreePosition(package, draft.X, draft.Y, draft.Yaw);
    }

    /// <summary>
    /// A revision that keeps its predecessor's map and position writes no new pose. Such a pose may predate the
    /// clearance rule, and refusing it would stop Staff editing the content of a POI whose PASS still stands.
    /// </summary>
    public static void ValidateWrittenPosition(MapVersion map, PoiProposalDraft draft, MapPoiSettings settings,
        PoiProposalRevision? previous = null)
    {
        if (previous is not null && previous.MapVersionId == draft.MapVersionId && previous.X == draft.X && previous.Y == draft.Y)
        {
            ValidatePosition(map, draft);
            return;
        }
        EnsurePersistedPrecision(draft);
        var package = MapPackageValidator.Validate(map.PackageBytes);
        MapPackageValidator.EnsureClearPosition(package, draft.X, draft.Y, draft.Yaw, settings.PoiClearanceMeters);
    }

    /// <summary>
    /// ADR-0084: a revision that keeps its predecessor's map and X/Y writes no new position, so a pair saved before the
    /// rule can still be edited. Everything else is compared with the other POIs on the draft's map.
    /// </summary>
    public static bool WritesNewPosition(PoiProposalDraft draft, PoiProposalRevision? previous) =>
        previous is null || previous.MapVersionId != draft.MapVersionId || previous.X != draft.X || previous.Y != draft.Y;

    /// <summary>The nearest POI other than <paramref name="selfId"/> closer than Routes:MinStopSeparationMeters, if any.</summary>
    public static (PoiPosition Poi, decimal Distance)? FindTooClose(IEnumerable<PoiPosition> others, Guid? selfId,
        decimal x, decimal y, RouteRuleSettings rules) =>
        others.Where(other => other.ProposalId != selfId)
            .Select(other => (Poi: other, Distance: RouteRuleSettings.Distance(x, y, other.X, other.Y)))
            .Where(item => item.Distance < rules.MinStopSeparationMeters)
            .OrderBy(item => item.Distance).ThenBy(item => item.Poi.ProposalId)
            .Select(item => ((PoiPosition, decimal)?)item).FirstOrDefault();

    public static string TooCloseMessage(PoiPosition poi, decimal distance, RouteRuleSettings rules) =>
        $"Điểm quá gần POI \"{poi.Name}\" (cách {Meters(distance)} m). Các POI trên cùng bản đồ phải cách nhau ít nhất {Meters(rules.MinStopSeparationMeters)} m.";

    /// <summary>Throws the 422 POI_TOO_CLOSE_TO_EXISTING when another POI on the map is inside the separation distance.</summary>
    public static async Task EnsureApartFromOtherPoisAsync(IPoiProposalRepository proposalRepository, Guid mapVersionId,
        Guid? selfId, decimal x, decimal y, RouteRuleSettings rules, CancellationToken cancellationToken)
    {
        var others = await proposalRepository.ListActivePoiPositionsAsync(mapVersionId, cancellationToken);
        if (FindTooClose(others, selfId, x, y, rules) is not { } near) return;
        throw new ValidationException([new FluentValidation.Results.ValidationFailure("position", TooCloseMessage(near.Poi, near.Distance, rules))
        {
            ErrorCode = MapPoiErrorCodes.PoiTooCloseToExisting
        }]);
    }

    private static string Meters(decimal value) =>
        value.ToString("0.00", CultureInfo.InvariantCulture).Replace('.', ',');

    private static void EnsurePersistedPrecision(PoiProposalDraft draft)
    {
        if (draft.X != decimal.Round(draft.X, 4) || draft.Y != decimal.Round(draft.Y, 4) ||
            draft.Yaw != decimal.Round(draft.Yaw, 6) || draft.X is < -999999.9999m or > 999999.9999m ||
            draft.Y is < -999999.9999m or > 999999.9999m)
            throw new ValidationException("Tọa độ POI vượt độ chính xác cho phép (X, Y 4 số lẻ; hướng 6 số lẻ radian).");
    }

    /// <summary>The robot's newest check across all maps must be a pass on this exact version and package.</summary>
    public static bool IsDeployedOn(MapDeploymentCheck? latestDeployment, MapVersion map) =>
        map.IsCurrentlyDeployedOn(latestDeployment);
    public static PoiProposalRevision CreateRevision(Guid proposalId, int revisionNumber, Guid actorUserId,
        Guid requestId, byte[] requestHash, PoiProposalDraft draft, DateTimeOffset now) => new()
    {
        Id = Guid.NewGuid(),
        ProposalId = proposalId,
        RevisionNumber = revisionNumber,
        MapVersionId = draft.MapVersionId,
        Name = draft.Name,
        Purpose = draft.Purpose,
        Description = draft.Description,
        X = draft.X,
        Y = draft.Y,
        Yaw = draft.Yaw,
        CameraPreset = draft.CameraPreset,
        NavigationFingerprint = PoiNavigationFingerprint.Compute(draft),
        RequestId = requestId,
        RequestHash = requestHash,
        CreatedByUserId = actorUserId,
        CreatedAt = now
    };
    public const string DiscardedCode = "POI_PROPOSAL_DISCARDED";
    public const string InRouteCode = "POI_PROPOSAL_IN_ROUTE";
    public const string RetiredCode = "POI_RETIRED";
    public const string NotRetirableCode = "POI_NOT_RETIRABLE";
    public const string RetiredAudit = "POI_PROPOSAL_RETIRED";
    public const string ReactivatedAudit = "POI_PROPOSAL_REACTIVATED";
    /// <summary>The current revision is submitted and still waits for its own result (the verification queue holds it).</summary>
    public const string AwaitingResultCode = "POI_AWAITING_RESULT";
    /// <summary>The effective result for the current revision's fingerprint is PASS, so there is nothing to check again.</summary>
    public const string AlreadyPassedCode = "POI_ALREADY_PASSED";
    /// <summary>A same-pose resubmission needs a submitted current revision; a draft is submitted the ordinary way.</summary>
    public const string NotSubmittedCode = "POI_NOT_SUBMITTED";
    public const string ResubmittedSamePoseAudit = "POI_PROPOSAL_RESUBMITTED_SAME_POSE";

    public static bool HasPass(IEnumerable<PoiVerificationRecord> results) =>
        results.Any(result => result.ResultCode == "PASS");

    /// <summary>
    /// ADR-0051 amended by ADR-0062: a proposal may be discarded when no revision of it is a stop of any route revision
    /// (retired routes included; a Tour always points at a route revision). A proposal that never passed cannot be in a
    /// route, so the ADR-0051 case is a subset. The caller holds the proposal row lock, which SaveRouteRevision also takes.
    /// </summary>
    public static bool CanDiscard(PoiProposal proposal, bool usedInRoute) => proposal.CanDiscard(usedInRoute);

    /// <summary>"Ngưng dùng" is for a POI that once passed and cannot be discarded because a route uses it (ADR-0062).</summary>
    public static bool CanRetire(PoiProposal proposal, bool hasPass, bool usedInRoute) => proposal.CanRetire(hasPass, usedInRoute);

    public static bool CanReactivate(PoiProposal proposal) => proposal.CanReactivate;

    public static void EnsureNotDiscarded(PoiProposal proposal)
    {
        if (proposal.IsDiscarded)
            throw new ConflictException("POI này đã bị xoá khỏi danh sách nên không thể chỉnh sửa, gửi hay kiểm chứng.", DiscardedCode);
    }

    public static void EnsureNotRetired(PoiProposal proposal)
    {
        if (proposal.IsRetired)
            throw new ConflictException("POI này đã ngưng dùng nên không thể chỉnh sửa, gửi kiểm, ghi kết quả kiểm hay đổi thuyết minh. Dùng lại POI trước.", RetiredCode);
    }

    /// <summary>Every writer of new POI work: create revision, submit, verify, narration and import.</summary>
    public static void EnsureWritable(PoiProposal proposal)
    {
        EnsureNotDiscarded(proposal);
        EnsureNotRetired(proposal);
    }

    public static void EnsureCurrent(PoiProposal proposal, int expectedRevision, string expectedRowVersion)
    {
        EnsureWritable(proposal);
        if (proposal.CurrentRevision != expectedRevision ||
            !proposal.RowVersion.AsSpan().SequenceEqual(RowVersionToken.Decode(expectedRowVersion)))
            throw new ConflictException("The proposal changed since it was loaded. Reload it before retrying.", "STALE_VERSION");
    }
}
