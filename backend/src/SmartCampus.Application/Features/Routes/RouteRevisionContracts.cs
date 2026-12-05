using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRevisionStopInput(Guid PoiRevisionId, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps);
public sealed record RouteRevisionDraftInput(
    Guid RequestId, int ExpectedCurrentRevision, string Name, string? Description, Guid MapVersionId,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode,
    decimal? EndX, decimal? EndY, decimal? EndYaw,
    IReadOnlyList<RouteRevisionStopInput> Stops);
public sealed record RouteRevisionRequest(Guid RequestId, int ExpectedCurrentRevision);
public sealed record RouteRunRequest(
    Guid RequestId, string RobotCode, Guid ParticipatingStaffUserId,
    string ResultCode, bool AllStopsReached, bool SafelyStopped, bool LocalizationPassed,
    int MeasuredDurationSeconds, string? FailureReason, string EvidenceNote);

/// <summary>One stop of a revision. <c>Id</c> is the <c>RouteRevisionStops.Id</c> that a Tour's execution stop ids name.</summary>
public sealed record RouteRevisionStopView(Guid Id, Guid PoiRevisionId, Guid SourcePoiVerificationRecordId,
    int StopOrder, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps,
    string Name, decimal X, decimal Y, decimal Yaw, string CameraPreset,
    string? NarrationText = null, string? FallbackVideoUrl = null,
    // ADR-0061: the POI the stop's revision belongs to, so a reader can find that POI's newer revisions.
    Guid? PoiProposalId = null);
public sealed record RouteTestRunView(Guid Id, Guid RouteRevisionId, Guid MapVersionId, string MapPackageSha256,
    string RobotCode, Guid CheckedByUserId, Guid ParticipatingStaffUserId, string ResultCode,
    bool AllStopsReached, bool SafelyStopped, bool LocalizationPassed, int MeasuredDurationSeconds,
    string? FailureReason, string EvidenceNote, DateTimeOffset CheckedAt, string? MeasurementBasis);
/// <summary>What a route test measured. A run without a basis predates ADR-0035 and cannot size a reservation.</summary>
public static class RouteMeasurementBasis { public const string TotalWithDwell = "TOTAL_WITH_DWELL"; }
public sealed record RouteTestParticipantView(Guid UserId, string FullName, string Username);
public sealed record RouteRevisionSummaryView(Guid RevisionId, int RevisionNumber, Guid MapVersionId,
    string MapPackageSha256, string ConfigurationFingerprint, bool IsSubmitted, string VerificationStatus,
    Guid? EffectiveTestRunId, DateTimeOffset CreatedAt);
public sealed record RouteRevisionView(Guid RouteId, Guid RevisionId, int RevisionNumber, string Name,
    string? Description, Guid MapVersionId, string MapKey, string MapPackageSha256,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode, decimal? EndX, decimal? EndY,
    decimal? EndYaw, string ConfigurationFingerprint, bool IsSubmitted, string VerificationStatus,
    Guid? EffectiveTestRunId, string DurationStatus, int DwellDurationSeconds,
    IReadOnlyList<RouteRevisionStopView> Stops, IReadOnlyList<RouteTestRunView> TestRuns,
    IReadOnlyList<RouteRevisionSummaryView> RevisionHistory, IReadOnlyList<string> EligibilityIssues,
    bool IsActive = true, string RowVersion = "",
    // docs/lich-tour-theo-ca.md §4: kept apart from EligibilityIssues, which READY reads as stale POI evidence.
    string ScheduleFit = "UNKNOWN", int? ExpectedDurationSeconds = null,
    // ADR-0062: names of the stops whose POI is retired or discarded now. A new Tour is refused on such a revision.
    IReadOnlyList<string>? RetiredPoiNames = null,
    // A stop saved before ADR-0060 has no approved narration (NarrationRevisionId NULL): no new Tour until resaved.
    bool NarrationNotApproved = false,
    // Who closed the route for new Tours, from the ROUTE_DEACTIVATED audit; null while open.
    ActorStamp? DeactivatedBy = null);
public sealed record RouteAvailabilityRequest(Guid RequestId, string ExpectedRowVersion);
public sealed record RouteScheduledTourView(Guid Id, string Name, DateTimeOffset ScheduledStartAt, string State);
public sealed record RouteAvailabilityResult(Guid RouteId, bool IsActive, IReadOnlyList<RouteScheduledTourView> ScheduledTours);

public sealed record RoutePoiRevisionEvidence(PoiProposalRevision Revision, PoiVerificationRecord Verification);

public sealed record RouteNavigationStopConfiguration(int StopOrder, byte[] PoiNavigationFingerprint,
    string CameraPreset, IReadOnlyList<RouteHeadStep> HeadSteps);
public sealed record RouteNavigationConfiguration(Guid MapVersionId, byte[] MapPackageSha256,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode, decimal? EndX, decimal? EndY,
    decimal? EndYaw, IReadOnlyList<RouteNavigationStopConfiguration> Stops);
