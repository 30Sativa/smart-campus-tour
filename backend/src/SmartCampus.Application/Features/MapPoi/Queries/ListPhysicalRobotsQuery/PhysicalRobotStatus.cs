using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record NavStartGateView(bool Allowed, string? ReasonCode);

public sealed record PhysicalRobotStatus(
    Guid Id,
    string RobotCode,
    string? DisplayName,
    DateTimeOffset? FirstAcceptedSyncAt,
    string? FirstAcceptedMapKey,
    string? FirstAcceptedFrameId,
    string ConnectionStatus,
    DateTimeOffset? LastSyncReceivedAt,
    string CredentialStatus,
    DateTimeOffset? CredentialIssuedAt,
    Guid? CredentialIssuedByUserId,
    string? CredentialIssuedByName,
    string? CredentialHint,
    DateTimeOffset? CredentialRevokedAt,
    Guid? CredentialRevokedByUserId,
    string? CredentialRevokedByName,
    string RowVersion,
    // ADR-0104: what configuration writes compare; RowVersion changes on every telemetry write and is display state only.
    int ConfigVersion,
    Guid? AssignedMapVersionId,
    string? AssignedAreaName,
    int? AssignedVersionNumber,
    string? AssignedMapKey,
    string? AssignedFrameId,
    DateTimeOffset? MapAssignedAt,
    string? MapAssignedByName,
    string? LatestDeployedMapKey,
    string? LatestDeployedFrameId,
    bool? LatestDeploymentPassed,
    DateTimeOffset? DeactivatedAt,
    string? DeactivationReason,
    bool NeedsInspection,
    Guid? CurrentTourId,
    string? CurrentTourName,
    string? CurrentTourState,
    bool IsDispatchEnabled,
    RobotReadinessView Readiness,
    FleetRejectedReportView? LastRejectedReport = null,
    RobotMapLoadStatusView? MapLoad = null,
    // MapKey/FrameId of the newest ACCEPTED report (in-memory, received at LastSyncReceivedAt); null when none was
    // accepted since the API started. A refused report is in LastRejectedReport instead, never here.
    string? LatestReportMapKey = null,
    string? LatestReportFrameId = null,
    // ADR-0092: the robot's RUNNING/SAVING scan; while set the robot is MAPPING (not ready, takes no map).
    Mapping.ActiveMappingSessionView? ActiveMappingSession = null,
    string? LastHostId = null,
    string? LastHostname = null,
    DateTimeOffset? HostSeenAt = null,
    Guid? HostMovedToRobotId = null,
    string? HostMovedToRobotCode = null,
    string? HostMovedToRobotDisplayName = null,
    DateTimeOffset? HostMovedAt = null,
    // ADR-0092 start gate: newest command poll with the current key (in memory), and MappingStartRules' answer.
    DateTimeOffset? LastPollAt = null,
    Mapping.MappingStartView? MappingStart = null,
    bool NavActive = false,
    DateTimeOffset? NavChangedAt = null,
    string? OpenNavCommandKind = null,
    string? LastNavErrorCode = null,
    string? LastNavErrorMessage = null,
    DateTimeOffset? LastNavErrorAt = null,
    NavStartGateView? NavStartGate = null,
    // ADR-0096: which fleet_bridge runtime the robot last reported, and whether it is older than this server needs.
    BridgeVersionView? Bridge = null,
    // Rule A2 (ADR-0099): lets the scan picker allow a robot holding an unchecked version of the chosen area.
    string? AssignedAreaKey = null,
    bool? AssignedMapVersionChecked = null,
    // ADR-0100 update: the pose the robot saved before its last restart, only on the assigned map version.
    FleetSavedPose? LastSavedPose = null);
