using FluentValidation;
using Microsoft.Extensions.Logging;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;

public sealed class SyncFleetTelemetryHandler(
    IFleetTelemetryStore store,
    IFleetRobotConnectionConfirmationStore connectionConfirmationStore,
    TimeProvider clock,
    Microsoft.Extensions.Logging.ILogger<SyncFleetTelemetryHandler> logger,
    IFleetRobotHostTracker? hostTracker = null,
    IFleetRobotNavStateStore? navStateStore = null,
    ITechnicalNavAndPoiCheckNotifier? navNotifier = null,
    IRobotBridgeVersionRecorder? bridgeVersions = null,
    IFleetRobotSavedPoseStore? savedPoses = null,
    FleetSyncSettings? syncSettings = null) : IRequestHandler<SyncFleetTelemetry, SyncFleetTelemetryResult>
{
    public async Task<SyncFleetTelemetryResult> Handle(
        SyncFleetTelemetry request,
        CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        if (request.Robot.AssignedMapKey is null || request.Robot.AssignedFrameId is null)
        {
            await TryRecordHostAsync(request.Robot.RobotCode, request.Report.HostId, request.Report.Hostname, now, cancellationToken);
            await TryRecordBridgeVersionAsync(request.Robot.RobotCode, request.Report, now, cancellationToken);
            throw new ServiceUnavailableException("Robot map context is not configured.", "MAP_CONTEXT_UNCONFIGURED");
        }
        if (!string.Equals(request.Report.MapKey, request.Robot.AssignedMapKey, StringComparison.Ordinal) ||
            !string.Equals(request.Report.FrameId, request.Robot.AssignedFrameId, StringComparison.Ordinal))
        {
            // The robot list shows WRONG_MAP from this instead of a silent DISCONNECTED (ADR-0066 round 3).
            store.RecordRejected(request.Robot.RobotCode,
                new FleetRejectedReport(request.Report.MapKey, request.Report.FrameId, now));
            await TryRecordHostAsync(request.Robot.RobotCode, request.Report.HostId, request.Report.Hostname, now, cancellationToken);
            await TryRecordBridgeVersionAsync(request.Robot.RobotCode, request.Report, now, cancellationToken);
            // The robot's own assignment, so its AWAITING_MAP log can name the map it waits for (ADR-0090).
            throw new ConflictException("Telemetry map/frame context does not match robot configuration.", "MAP_CONTEXT_MISMATCH",
                new Dictionary<string, string[]>
                {
                    ["assignedMapKey"] = [request.Robot.AssignedMapKey],
                    ["assignedFrameId"] = [request.Robot.AssignedFrameId],
                });
        }

        var state = new FleetTelemetrySnapshot(request.Robot, request.Report, now);
        var result = await store.ApplyAsync(state, cancellationToken);
        if (result.Applied)
        {
            if (!request.IsConnectionConfirmedForCredential)
            {
                try
                {
                    await connectionConfirmationStore.TryRecordFirstAcceptedAsync(
                        request.Robot.RobotCode, request.VerifiedCredentialHash,
                        request.Report.MapKey, request.Report.FrameId, now, cancellationToken);
                }
                catch (Exception exception)
                {
                    logger.LogError(exception,
                        "Accepted Fleet Sync report could not persist first connection confirmation for robot {RobotCode}; telemetry remains accepted.",
                        request.Robot.RobotCode);
                }
            }

            await TryRecordHostAsync(request.Robot.RobotCode, request.Report.HostId, request.Report.Hostname, now, cancellationToken);
            await TryRecordBridgeVersionAsync(request.Robot.RobotCode, request.Report, now, cancellationToken);
            if (request.Report.NavActive is { } navActive)
                await TrySyncNavActiveAsync(request.Robot.RobotCode, navActive, now, cancellationToken);
            if (request.Report.LastSavedPose is { } savedPose)
                await TrySyncSavedPoseAsync(request.Robot.RobotCode, savedPose, now, cancellationToken);
        }
        return new SyncFleetTelemetryResult(!result.Applied, now, result.Current);
    }

    private async Task TrySyncNavActiveAsync(
        string robotCode,
        bool navActive,
        DateTimeOffset changedAt,
        CancellationToken cancellationToken)
    {
        if (navStateStore is null)
            return;

        try
        {
            if (await navStateStore.TrySyncNavActiveAsync(robotCode, navActive, changedAt, cancellationToken) is { Changed: true, RobotId: var robotId })
                navNotifier?.RobotNavUpdated(robotId, navActive, null);
        }
        catch (Exception exception)
        {
            logger.LogError(exception,
                "Fleet Sync report could not persist navActive state for robot {RobotCode}; telemetry processing continues.",
                robotCode);
        }
    }

    /// <summary>ADR-0100 update: a malformed or future pose is ignored rather than refusing telemetry.</summary>
    private async Task TrySyncSavedPoseAsync(string robotCode, FleetSavedPose pose, DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        if (savedPoses is null ||
            !RobotSavedPose.IsValid(pose, now, syncSettings?.MaximumFutureSkew ?? TimeSpan.FromSeconds(5)))
            return;
        try
        {
            await savedPoses.TrySyncAsync(robotCode, pose, cancellationToken);
        }
        catch (Exception exception)
        {
            logger.LogError(exception,
                "Fleet Sync report could not persist the last saved pose for robot {RobotCode}; telemetry processing continues.", robotCode);
        }
    }

    /// <summary>ADR-0096: also from a refused report, so an outdated bridge that cannot sync still shows its version.
    /// A malformed value is ignored rather than refusing telemetry.</summary>
    private async Task TryRecordBridgeVersionAsync(string robotCode, FleetTelemetryReport report, DateTimeOffset seenAt,
        CancellationToken cancellationToken)
    {
        if (bridgeVersions is null || BridgeVersion.NormalizeCommit(report.BridgeCommit) is not { } commit)
            return;
        try
        {
            await bridgeVersions.RecordAsync(robotCode, commit, report.BridgeBuild is >= 0 ? report.BridgeBuild : null, seenAt, cancellationToken);
        }
        catch (Exception exception)
        {
            logger.LogError(exception,
                "Fleet Sync report could not persist the bridge version for robot {RobotCode}; telemetry processing continues.", robotCode);
        }
    }

    private async Task TryRecordHostAsync(
        string robotCode,
        string? hostId,
        string? hostname,
        DateTimeOffset seenAt,
        CancellationToken cancellationToken)
    {
        if (hostTracker is null || !NormalizedRobotHostIdentity.Normalize(hostId, hostname).HasAny)
            return;

        try
        {
            await hostTracker.RecordHostSeenAsync(
                robotCode, hostId, hostname, seenAt, IFleetRobotHostTracker.SourceFleetSync, cancellationToken);
        }
        catch (Exception exception)
        {
            logger.LogError(exception,
                "Fleet Sync report could not persist host identity for robot {RobotCode}; telemetry processing continues.",
                robotCode);
        }
    }
}
